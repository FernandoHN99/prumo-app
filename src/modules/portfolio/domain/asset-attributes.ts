import { cleanName, normalizeKey, USD_SYMBOL } from "@/modules/portfolio/domain/asset-kinds";
import { assetTypeOf, isAssetType } from "@/modules/portfolio/domain/classification";
import { supportsAutoIncome } from "@/modules/portfolio/domain/fixed-income-policy";
import { MAX_LIQUIDITY_LENGTH, normalizeLiquidity } from "@/modules/portfolio/domain/liquidity";
import { MAX_ASSET_NAME_LENGTH } from "@/modules/portfolio/domain/month-edit-rules";
import { AssetAttributeError } from "@/modules/portfolio/domain/rate-input";

// Atributos do ativo editados pelo formulário da posição (spec 043): nome
// (spec 040), liquidez (spec 039), vencimento (spec 026) e conta corrente
// (spec 059). São do ativo, não
// da competência, e valem para todos os meses.
//
// A chave do ativo leva o nome e, no fim, o vencimento:
// `market:<nome>:<TICKER>[:vencimento]` ou
// `private:<instituição>:<nome>[:vencimento]`. Ao editar, a chave acompanha o
// nome e o vencimento novos e não pode coincidir com a de outro ativo. Nada é
// inferido do nome: o vencimento é o que o usuário informa.

const DAY_SUFFIX = /:\d{4}-\d{2}-\d{2}$/;


export type AssetAttributes = {
  name: string;
  liquidity: string | null;
  /** AAAA-MM-DD */
  maturityDate: string | null;
  /**
   * Conta corrente (spec 059): só em ativos sem cotação de mercado (saldos em
   * reais e caixa em dólar). Ausente, fica como está.
   */
  cashAccount?: boolean;
  /**
   * Rendimento automático (spec 079), só na renda fixa e no caixa em reais; a
   * taxa é de cada classificação do rateio. Ausente, fica como está.
   */
  autoIncome?: boolean;
  /** Tipo do ativo (spec 068), uma das chaves de `ASSET_TYPES`. Ausente, fica como está. */
  assetType?: string;
};

/** Estado do ativo antes da edição, para o desfazer. */
export type AssetState = {
  id: string;
  name: string;
  normalizedKey: string;
  liquidity: string | null;
  maturityDate: Date | null;
  cashAccount: boolean;
  autoIncome: boolean;
  assetType: string | null;
};

/** O ativo como está gravado, com o que a edição confere. */
export type AssetCurrent = AssetState & { quoteSymbol: string | null; baseCurrency: string };

export type AssetAttributesPlan = {
  /** Os campos novos do ativo. */
  data: Omit<AssetState, "id">;
  /** O estado de antes, para o desfazer. */
  previous: AssetState;
};

/**
 * Decide a edição dos atributos do ativo (spec 043), sem banco: confere nome, liquidez, vencimento, conta corrente,
 * rendimento automático e tipo, e monta a chave nova. Devolve nulo quando nada mudou. Quem grava confere antes que a
 * chave nova não é de outro ativo.
 */
export function planAssetAttributes(asset: AssetCurrent, next: AssetAttributes): AssetAttributesPlan | null {
  const name = cleanName(next.name);
  const normalizedName = normalizeKey(name);

  if (!normalizedName || name.length > MAX_ASSET_NAME_LENGTH) {
    throw new AssetAttributeError(`Informe um nome com até ${MAX_ASSET_NAME_LENGTH} caracteres.`);
  }

  const liquidity = normalizeLiquidity(next.liquidity);

  if (liquidity && liquidity.length > MAX_LIQUIDITY_LENGTH) {
    throw new AssetAttributeError(`A liquidez aceita até ${MAX_LIQUIDITY_LENGTH} caracteres.`);
  }

  const maturity = next.maturityDate;

  // Saldos em dólar, como o Time Deposit, aceitam vencimento (spec 040).
  const treasuryMaturity = asset.quoteSymbol?.startsWith("TD:") ? asset.quoteSymbol.slice(-10) : null;
  if (treasuryMaturity && maturity !== treasuryMaturity) {
    throw new AssetAttributeError("O vencimento do Tesouro é definido pelo título selecionado.");
  }
  if (maturity && asset.quoteSymbol && asset.quoteSymbol !== USD_SYMBOL && !treasuryMaturity) {
    throw new AssetAttributeError("Ativos cotados não têm vencimento.");
  }

  if (maturity && !isValidDay(maturity)) {
    throw new AssetAttributeError("Informe uma data de vencimento válida.");
  }

  const currentMaturity = asset.maturityDate ? asset.maturityDate.toISOString().slice(0, 10) : null;
  const cashAccount = next.cashAccount ?? asset.cashAccount;

  if (cashAccount && asset.quoteSymbol && asset.quoteSymbol !== USD_SYMBOL) {
    throw new AssetAttributeError("Só caixas em reais ou em dólar podem ser conta corrente.");
  }

  // Rendimento automático (spec 079): só renda fixa e caixa em reais, sem
  // cotação de mercado. A taxa de cada classificação é conferida com o rateio.
  const autoIncome = next.autoIncome ?? asset.autoIncome;
  const typeForIncome = next.assetType ?? assetTypeOf({ ...asset, name: asset.name });

  if (autoIncome && (asset.quoteSymbol || !supportsAutoIncome(typeForIncome))) {
    throw new AssetAttributeError("Só renda fixa e caixa em reais, sem cotação de mercado, têm rendimento automático.");
  }

  if (next.assetType !== undefined && !isAssetType(next.assetType)) {
    throw new AssetAttributeError("Escolha um tipo de ativo da lista.");
  }

  const assetType = next.assetType ?? asset.assetType;

  if (
    asset.name === name &&
    asset.liquidity === liquidity &&
    currentMaturity === maturity &&
    asset.cashAccount === cashAccount &&
    asset.autoIncome === autoIncome &&
    asset.assetType === assetType
  ) {
    return null;
  }

  const parts = asset.normalizedKey.replace(DAY_SUFFIX, "").split(":");
  const nameIndex = parts[0] === "private" ? 2 : 1;

  if (parts.length <= nameIndex) {
    throw new AssetAttributeError("Não foi possível identificar a chave deste ativo.");
  }

  parts[nameIndex] = normalizedName;
  const normalizedKey = `${parts.join(":")}${maturity ? `:${maturity}` : ""}`;

  return {
    data: {
      name,
      normalizedKey,
      liquidity,
      maturityDate: maturity ? new Date(`${maturity}T00:00:00.000Z`) : null,
      cashAccount,
      autoIncome,
      assetType,
    },
    previous: {
      id: asset.id,
      name: asset.name,
      normalizedKey: asset.normalizedKey,
      liquidity: asset.liquidity,
      maturityDate: asset.maturityDate,
      cashAccount: asset.cashAccount,
      autoIncome: asset.autoIncome,
      assetType: asset.assetType,
    },
  };
}

function isValidDay(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= "2000-01-01" && day <= "2100-12-31" && !Number.isNaN(Date.parse(`${day}T00:00:00Z`));
}
