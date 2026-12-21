import { left, type Either } from "@/core/either";
import { Decimal } from "@/core/decimal";
import type { CreatedEntities, MonthEditRepositories, VerifiedTickers } from "@/modules/portfolio/application/ports/month-editing";
import { assertIncomeRates } from "@/modules/portfolio/application/use-cases/month-editing/auto-income";
import type { EditResult, MonthEditor } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import {
  ASSET_KIND_DEFINITIONS,
  baseCurrencyOf,
  buildAssetKey,
  duplicateAssetMessage,
  normalizeKey,
  normalizeTicker,
  providerForQuote,
  USD_SYMBOL,
  type AssetKind,
} from "@/modules/portfolio/domain/asset-kinds";
import { MAX_LIQUIDITY_LENGTH, normalizeLiquidity } from "@/modules/portfolio/domain/liquidity";
import {
  assertAllocationRules,
  formatDay,
  incomeOfNewAsset,
  MAX_ASSET_NAME_LENGTH,
  MAX_ENTITY_NAME_LENGTH,
  MonthEditError,
  normalizeStrategy,
  parseAllocations,
  parseMaturityDate,
  parseNonNegative,
  parsePositive,
  requireName,
  transactionDay,
  type AllocationInput,
} from "@/modules/portfolio/domain/month-edit-rules";
import { hasUsdInput, isUsdTracked, NO_USD_VALUES, type UsdValues } from "@/modules/portfolio/application/usd-transactions";
import { currentReferenceMonth, lastDayOf, toDateKey } from "@/modules/quotes/domain/calendar";

/** Conta nova, numa instituição existente ou também nova (spec 026). */
export type NewAccountInput = { institutionId: string | null; institutionName: string | null; name: string };

/** Ativo novo com a conferência do ticker (spec 026). */
export type NewAssetInput = {
  name: string;
  kind: AssetKind;
  ticker: string | null;
  maturityDate: string | null;
  /** Prazo de liquidez, opcional (spec 039). */
  liquidity?: string | null;
  quoteCheckToken: string | null;
  manualPriceBrl: string | null;
  /** Conta corrente (spec 059), só no caixa em reais e no caixa em dólar. */
  cashAccount?: boolean;
  /** Rendimento automático (spec 079) e o dia da aplicação, desde quando o valor rende. */
  autoIncome?: boolean;
  appliedOn?: string | null;
};

/** Inclusão pelo formulário da posição (spec 043), já com o rateio completo. */
export type PositionAddition = {
  accountId?: string;
  newAccount?: NewAccountInput;
  assetId?: string;
  newAsset?: NewAssetInput;
  value: string;
  /**
   * O que `value` informa num ativo cotado (spec 070): a quantidade, o padrão, ou o valor da posição em reais, de que
   * o servidor tira a quantidade pela cotação do mês. Nos saldos em reais, o valor é sempre o saldo.
   */
  valueKind?: "quantity" | "amount";
  /** Como o valor entra (spec 056): saldo que a posição já tinha ou aporte de dinheiro novo. */
  initialKind?: "OPENING" | "CONTRIBUTION";
  /** Preço executado do aporte inicial num ativo cotado; sem ele, a cotação do mês. */
  executedPriceBrl?: string | null;
  /** Custo em US$ do movimento inicial de um ativo em dólar (spec 113); sem ele, estima pelo câmbio da data. */
  initialAmountUsd?: string | null;
  initialExchangeRateBrl?: string | null;
  strategy: string | null;
  allocations: AllocationInput[];
};

/** Cadastros criados neste salvamento, pela chave normalizada: duas posições novas na mesma instituição nova criam a instituição uma vez só. */
type AdditionBatch = {
  month: { id: string; referenceDate: Date };
  isCurrentMonth: boolean;
  quoteBySymbol: Map<string, Decimal>;
  institutions: Map<string, { id: string; name: string }>;
  accounts: Map<string, string>;
  assets: Map<string, { id: string; signature: string; quoteSymbol: string | null }>;
  created: CreatedEntities;
};

/**
 * Inclui uma posição pelo formulário (spec 043): conta e ativo existentes ou novos, com o rateio informado. Um ativo
 * que já existe é reaproveitado. A posição nasce com o movimento inicial (spec 056).
 */
export class AddPositionUseCase {
  constructor(
    private readonly editor: MonthEditor,
    private readonly tickers: VerifiedTickers,
  ) {}

  async execute({ monthId, addition }: { monthId: string; addition: PositionAddition }): Promise<Either<MonthEditError, EditResult>> {
    let allocations: ReturnType<typeof parseAllocations>;

    try {
      allocations = parseAllocations(addition.allocations);
    } catch (error) {
      if (error instanceof MonthEditError) {
        return left(error);
      }
      throw error;
    }

    return this.editor.edit(monthId, async (repositories, month) => {
      const { positions, catalog, quotes, income, usd } = repositories;
      const existing = await positions.identities(month.id);
      const values = await quotes.monthValues(month.referenceDate);
      const batch: AdditionBatch = {
        month,
        isCurrentMonth: month.referenceDate.getTime() === currentReferenceMonth().getTime(),
        quoteBySymbol: new Map([...values].map(([symbol, quote]) => [symbol, quote.valueBrl])),
        institutions: new Map(),
        accounts: new Map(),
        assets: new Map(),
        created: { institutionIds: [], accountIds: [], assetIds: [], dailyQuoteIds: [] },
      };
      const account = await this.resolveAccount(repositories, addition, batch);
      const asset = await this.resolveAsset(repositories, addition, account, batch);

      if (existing.some((position) => position.accountId === account.id && position.assetId === asset.id)) {
        throw new MonthEditError("Este ativo já possui posição nesta instituição e competência.");
      }

      const value = parseNonNegative(addition.value);
      let unitPriceBrl: Decimal | null = null;
      let quantity = value.toDecimalPlaces(2);
      let totalBrl = quantity;

      if (asset.quoteSymbol) {
        const price = batch.quoteBySymbol.get(asset.quoteSymbol);

        if (!price) {
          throw new MonthEditError(`Não há cotação de ${asset.quoteSymbol} nesta competência. Informe-a na página de cotações.`);
        }
        unitPriceBrl = price;

        if (addition.valueKind === "amount") {
          // Valor da posição em reais, como o saldo do Tesouro no banco: o total fica o digitado, e a quantidade, a que
          // ele compra pela cotação.
          totalBrl = value.toDecimalPlaces(2);
          quantity = totalBrl.div(price).toDecimalPlaces(12);
        } else {
          quantity = value;
          totalBrl = value.mul(price).toDecimalPlaces(2);
        }
      }

      assertAllocationRules(allocations);
      const positionId = await positions.create({
        monthId: month.id,
        accountId: account.id,
        assetId: asset.id,
        quantity,
        unitPriceBrl,
        exchangeRateBrl: asset.quoteSymbol ? (batch.quoteBySymbol.get(USD_SYMBOL) ?? null) : null,
        totalBrl,
        strategy: normalizeStrategy(addition.strategy),
      });
      await positions.setAllocations(positionId, allocations);
      const automatic = await assertIncomeRates(repositories, asset.id, allocations);

      // A posição nasce com o movimento inicial (spec 056): saldo inicial ou aporte. A base do mês fica zero e a
      // quantidade vem do movimento.
      if (quantity.greaterThan(0)) {
        // O dia da aplicação vale só para a renda fixa criada nesta inclusão; um ativo que já existia entra pelo dia do
        // movimento no mês.
        const appliedOn = batch.created.assetIds.includes(asset.id) ? await catalog.appliedOn(asset.id) : null;

        if (appliedOn && appliedOn > lastDayOf(month.referenceDate)) {
          throw new MonthEditError(`O dia da aplicação fica até o fim da competência (${formatDay(lastDayOf(month.referenceDate))}).`);
        }

        const contribution = addition.initialKind === "CONTRIBUTION";
        const executed =
          contribution && unitPriceBrl ? (addition.executedPriceBrl ? parsePositive(addition.executedPriceBrl, 8) : unitPriceBrl) : null;
        const occurredOn = appliedOn ?? transactionDay(month.referenceDate);
        let amountBrl = executed ? quantity.mul(executed).toDecimalPlaces(2) : totalBrl;
        let usdValues: UsdValues = NO_USD_VALUES;
        const currency = await catalog.currencyOf(asset.id);
        const usdInput = { amountUsd: addition.initialAmountUsd, exchangeRateBrl: addition.initialExchangeRateBrl };

        // Ativo em dólar (spec 113): o custo em US$ do saldo inicial ou do aporte. Com o US$ ou o câmbio digitado, o
        // custo em reais sai deles; sem eles, o US$ é estimado pelo câmbio do dia da operação (nunca o do mês).
        if (currency && isUsdTracked(currency)) {
          const typed = hasUsdInput(usdInput);
          const resolved = await usd.resolve({
            ...usdInput,
            occurredOn: toDateKey(occurredOn),
            quantity,
            // O custo de um saldo inicial é o US$ informado, não o valor de mercado do mês.
            amountBrl: typed && !contribution ? null : amountBrl,
          });
          usdValues = resolved.values;
          amountBrl = resolved.amountBrl ?? amountBrl;
        } else if (hasUsdInput(usdInput)) {
          throw new MonthEditError("O valor em US$ e o câmbio valem só para ativos cotados em dólar.");
        }

        await positions.createTransaction({
          positionId,
          kind: contribution ? "CONTRIBUTION" : "OPENING",
          occurredOn,
          quantity,
          // O saldo inicial não é custo de compra: sem preço executado.
          unitPriceBrl: executed,
          amountBrl,
          ...usdValues,
        });

        // Rendimento automático (spec 079): o valor informado é o aplicado no dia da aplicação, e o saldo bruto sai do
        // cálculo até hoje. Uma aplicação de antes da competência rende desde o próprio dia.
        if (automatic) {
          await positions.setCalculationStart(positionId, appliedOn && appliedOn < month.referenceDate ? appliedOn : month.referenceDate);
          await income.value({ positionId });
        }
      }

      return hasCreated(batch.created) ? { created: batch.created } : undefined;
    });
  }

  private async resolveAccount({ catalog }: MonthEditRepositories, addition: PositionAddition, batch: AdditionBatch) {
    if (addition.accountId) {
      const account = await catalog.findAccount(addition.accountId);

      if (!account) {
        throw new MonthEditError("A conta escolhida não existe.");
      }

      return account;
    }

    const input = addition.newAccount;

    if (!input) {
      throw new MonthEditError("Escolha a conta da posição.");
    }

    const institution = await this.resolveInstitution(catalog, input, batch);
    const name = requireName(input.name, MAX_ENTITY_NAME_LENGTH, "o nome da conta");
    const key = `${institution.id}:${normalizeKey(name)}`;
    const reused = batch.accounts.get(key);

    if (reused) {
      return { id: reused, institutionName: institution.name };
    }

    const duplicate = (await catalog.accountNames(institution.id)).find((existing) => normalizeKey(existing) === normalizeKey(name));

    if (duplicate) {
      throw new MonthEditError(`A conta "${duplicate}" já existe em ${institution.name}. Escolha-a na lista.`);
    }

    const id = await catalog.createAccount(institution.id, name);
    batch.accounts.set(key, id);
    batch.created.accountIds.push(id);

    return { id, institutionName: institution.name };
  }

  private async resolveInstitution(catalog: MonthEditRepositories["catalog"], input: NewAccountInput, batch: AdditionBatch) {
    if (input.institutionId) {
      const institution = await catalog.findInstitution(input.institutionId);

      if (!institution) {
        throw new MonthEditError("A instituição escolhida não existe.");
      }

      return institution;
    }

    const name = requireName(input.institutionName ?? "", MAX_ENTITY_NAME_LENGTH, "o nome da instituição");
    const normalizedName = normalizeKey(name);
    const reused = batch.institutions.get(normalizedName);

    if (reused) {
      return reused;
    }

    const existing = await catalog.findInstitutionByKey(normalizedName);

    if (existing) {
      throw new MonthEditError(`A instituição "${existing.name}" já existe. Escolha-a na lista.`);
    }

    const institution = await catalog.createInstitution(name, normalizedName);
    batch.institutions.set(normalizedName, institution);
    batch.created.institutionIds.push(institution.id);

    return institution;
  }

  private async resolveAsset(
    repositories: MonthEditRepositories,
    addition: PositionAddition,
    account: { institutionName: string },
    batch: AdditionBatch,
  ): Promise<{ id: string; quoteSymbol: string | null }> {
    const { catalog } = repositories;

    if (addition.assetId) {
      const asset = await catalog.findAsset(addition.assetId);

      if (!asset) {
        throw new MonthEditError("O ativo escolhido não existe.");
      }

      return asset;
    }

    const input = addition.newAsset;

    if (!input) {
      throw new MonthEditError("Escolha o ativo da posição.");
    }

    const definition = ASSET_KIND_DEFINITIONS[input.kind];
    const name = requireName(input.name, MAX_ASSET_NAME_LENGTH, "o nome do ativo");
    const symbol = definition.ticker === null ? null : normalizeTicker(input.kind, input.ticker ?? "");

    if (definition.ticker !== null && !symbol) {
      throw new MonthEditError(`Informe um ticker válido para ${name}.`);
    }

    const officialMaturity = input.kind === "treasury" ? (symbol?.slice(-10) ?? null) : null;
    if (officialMaturity && input.maturityDate && input.maturityDate !== officialMaturity) {
      throw new MonthEditError("O vencimento deve ser o do título oficial selecionado.");
    }
    const maturityDate = parseMaturityDate(officialMaturity ?? input.maturityDate);

    if (maturityDate && !definition.allowsMaturity) {
      throw new MonthEditError("Só ativos sem ticker de mercado têm vencimento.");
    }

    const maturityKey = maturityDate ? maturityDate.toISOString().slice(0, 10) : null;
    const normalizedKey = buildAssetKey({ name, ticker: symbol, institutionName: account.institutionName, maturityDate: maturityKey });
    const signature = JSON.stringify([input.kind, symbol, maturityKey]);
    const reused = batch.assets.get(normalizedKey);

    if (reused) {
      if (reused.signature !== signature) {
        throw new MonthEditError(`Duas posições novas criam o ativo ${name} com dados diferentes.`);
      }

      return { id: reused.id, quoteSymbol: reused.quoteSymbol };
    }

    const existing = await catalog.findAssetByKey(normalizedKey);

    if (existing) {
      throw new MonthEditError(duplicateAssetMessage({ name: existing.name, kind: input.kind, symbol, maturityDate: maturityKey }));
    }

    const verifiedCoinId = symbol ? await this.ensureMonthQuote(repositories, input, symbol, batch) : null;
    // A moeda da CoinGecko fica no ativo para a atualização de cotações não buscar outra moeda com o mesmo símbolo. Um
    // símbolo que outro ativo já cota mantém a moeda dele.
    const quoteProviderId =
      symbol && definition.provider === "coingecko"
        ? ((await catalog.providerIdOf(symbol)) ?? verifiedCoinId)
        : definition.provider === "tesouro"
          ? verifiedCoinId
          : null;

    const id = await catalog.createAsset({
      normalizedKey,
      name,
      ticker: symbol,
      quoteSymbol: symbol,
      baseCurrency: baseCurrencyOf(input.kind, symbol),
      maturityDate,
      liquidity: normalizeLiquidity(input.liquidity)?.slice(0, MAX_LIQUIDITY_LENGTH) ?? null,
      quoteProviderId,
      cashAccount: Boolean(input.cashAccount) && (input.kind === "brl-cash" || input.kind === "usd-balance"),
      // O tipo da inclusão é o tipo do ativo (spec 068).
      assetType: input.kind,
      ...incomeOfNewAsset(input),
    });
    batch.assets.set(normalizedKey, { id, signature, quoteSymbol: symbol });
    batch.created.assetIds.push(id);

    return { id, quoteSymbol: symbol };
  }

  /**
   * Garante a cotação do mês para o símbolo de um ativo novo. Um símbolo já cotado na competência usa a cotação
   * existente. Os demais exigem a conferência do ticker: com o ticker encontrado e a competência do mês corrente, vale
   * a cotação de hoje, também gravada no histórico diário; com o provedor indisponível ou numa competência passada,
   * vale a cotação digitada. Devolve a moeda da CoinGecko conferida, quando houver.
   */
  private async ensureMonthQuote(
    { quotes }: MonthEditRepositories,
    input: NewAssetInput,
    symbol: string,
    batch: AdditionBatch,
  ): Promise<string | null> {
    const definition = ASSET_KIND_DEFINITIONS[input.kind];
    const instrumentType = definition.instrumentType ?? "FIAT";
    const baseCurrency = baseCurrencyOf(input.kind, symbol);
    const provider = providerForQuote(instrumentType, baseCurrency);
    const stored = await quotes.storedType(symbol);

    if (definition.ticker === "market" && stored && providerForQuote(stored.instrumentType, stored.baseCurrency) !== provider) {
      throw new MonthEditError(`${symbol} já é cotado na carteira por outro provedor. Escolha o tipo correspondente.`);
    }

    if (batch.quoteBySymbol.has(symbol)) {
      return null;
    }

    if (definition.ticker !== "market") {
      throw new MonthEditError(`Não há cotação de ${symbol} nesta competência. Informe-a na página de cotações.`);
    }

    const verified = input.quoteCheckToken ? this.tickers.read(input.quoteCheckToken, batch.month.id) : null;

    if (!verified || verified.symbol !== symbol || verified.kind !== input.kind) {
      throw new MonthEditError(`A conferência do ticker ${symbol} expirou. Confira o ticker novamente e tente salvar.`);
    }

    const useFetched = verified.status === "found" && verified.priceBrl !== null && batch.isCurrentMonth;
    const official = useFetched ? new Decimal(verified.priceBrl!).toDecimalPlaces(8) : null;
    const typed = input.manualPriceBrl ? parsePositive(input.manualPriceBrl, 8) : null;

    if (!official && !typed) {
      throw new MonthEditError(`Informe a cotação de ${symbol} em reais.`);
    }

    // No Tesouro, o preço digitado vale por cima do oficial, só para o usuário e só nesta competência (spec 070); nos
    // demais, o oficial do mês corrente.
    const own = typed && (!official || (input.kind === "treasury" && !typed.equals(official))) ? typed : null;
    const valueBrl = own ?? official!;
    const type = { instrumentType, baseCurrency };

    if (official) {
      // A cotação de hoje é dos provedores e vale para todos (spec 051); outro usuário pode tê-la gravado no meio-tempo.
      await quotes.createShared({ ...type, referenceDate: batch.month.referenceDate, symbol, valueBrl: official, quoteDate: verified.quoteDate });
    }

    if (own) {
      // A digitada vale só para o usuário, como a edição à mão da página de cotações.
      await quotes.saveManual({ ...type, referenceDate: batch.month.referenceDate, symbol, valueBrl });
    }
    batch.quoteBySymbol.set(symbol, valueBrl);

    // O ticker novo entra no cadastro como pendente, e o job agendado carrega o histórico dele (spec 053).
    await quotes.registerSymbol(symbol, type, verified.coinId);

    if (verified.status === "found" && verified.priceBrl !== null) {
      const created = await quotes.createDailyIfMissing({
        ...type,
        symbol,
        quoteDate: verified.quoteDate,
        valueBrl: new Decimal(verified.priceBrl).toDecimalPlaces(8),
        provider: verified.provider,
        fetchedAt: verified.fetchedAt,
      });

      if (created) {
        batch.created.dailyQuoteIds.push(created);
      }
    }

    return verified.coinId;
  }
}

function hasCreated(created: CreatedEntities) {
  return created.institutionIds.length + created.accountIds.length + created.assetIds.length + created.dailyQuoteIds.length > 0;
}
