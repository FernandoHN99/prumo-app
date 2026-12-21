import { Decimal } from "@/core/decimal";
import { UseCaseError } from "@/core/use-case-error";
import { cleanName, normalizeKey, type AssetKind } from "@/modules/portfolio/domain/asset-kinds";
import { classificationIssue } from "@/modules/portfolio/domain/classification";
import { indexerOfSubclass, supportsAutoIncome } from "@/modules/portfolio/domain/fixed-income-policy";
import { parseCdiPercent, parseFixedRate } from "@/modules/portfolio/domain/rate-input";
import { calendarDay, lastDayOf, toDateKey } from "@/modules/quotes/domain/calendar";

// Regras puras da edição da carteira (spec 142, F4): validação do que o usuário digita, rateio e datas. Sem banco: os
// casos de uso e os testes chamam direto.

/** Erro esperado da edição de uma competência; a mensagem é a que o usuário vê. */
export class MonthEditError extends UseCaseError {
  readonly code = "MONTH_EDIT";
}

export const MAX_STRATEGY_LENGTH = 60;
export const MAX_LABEL_LENGTH = 80;
export const MAX_ENTITY_NAME_LENGTH = 60;
export const MAX_ASSET_NAME_LENGTH = 80;

/** Rateio do formulário (spec 043). */
export type AllocationInput = {
  assetClass: string;
  subclass: string;
  duration: string;
  weightPercent: string;
  /**
   * Rentabilidade da classificação (spec 079): % do CDI no pós-fixado, taxa ao
   * ano no prefixado. Opcional.
   */
  ratePercent?: string | null;
};

/** Os campos do ativo novo que valem para o rendimento automático. */
export type NewAssetIncomeInput = { kind: AssetKind; autoIncome?: boolean; appliedOn?: string | null };

/**
 * Rendimento automático e dia da aplicação de um ativo novo (spec 079): só
 * renda fixa e caixa em reais. O dia da aplicação é pedido com o cálculo
 * ligado, desde quando o valor rende; a taxa vem de cada classificação.
 */
export function incomeOfNewAsset(input: NewAssetIncomeInput) {
  if (!input.autoIncome) {
    return {};
  }

  if (!supportsAutoIncome(input.kind)) {
    throw new MonthEditError("Só renda fixa e caixa em reais têm rendimento automático.");
  }

  const applied = input.appliedOn && /^\d{4}-\d{2}-\d{2}$/.test(input.appliedOn) ? new Date(`${input.appliedOn}T00:00:00.000Z`) : null;

  if (!applied || Number.isNaN(applied.getTime()) || toDateKey(applied) !== input.appliedOn || applied > calendarDay(new Date()) || input.appliedOn < "2000-01-01") {
    throw new MonthEditError("Informe o dia da aplicação, até hoje, para calcular o rendimento.");
  }

  return { autoIncome: true, appliedOn: applied };
}

/**
 * Rateio do formulário: classe, subclasse e resgate preenchidos, sem
 * repetições, com pesos positivos que somam 100%. Devolve os pesos em fração.
 */
export function parseAllocations(inputs: AllocationInput[]) {
  const parsed = inputs.map((allocation) => {
    const subclass = normalizeLabel(allocation.subclass, "subclasse");

    return {
      assetClass: normalizeLabel(allocation.assetClass, "classe"),
      subclass,
      duration: normalizeLabel(allocation.duration, "resgate"),
      weight: parsePositive(allocation.weightPercent, 8).div(100),
      ratePercent: parseAllocationRate(subclass, allocation.ratePercent ?? null),
    };
  });

  if (parsed.length === 0) {
    throw new MonthEditError("Informe ao menos uma classificação.");
  }

  const identities = new Set(parsed.map((entry) => `${entry.assetClass}|${entry.subclass}|${entry.duration}`));
  if (identities.size !== parsed.length) {
    throw new MonthEditError("Há classificações repetidas com a mesma classe, subclasse e resgate.");
  }

  const sum = parsed.reduce((total, entry) => total.plus(entry.weight), new Decimal(0));
  if (sum.minus(1).abs().greaterThan("0.0001")) {
    throw new MonthEditError(`Os pesos somam ${sum.mul(100).toFixed(2)}%. A soma precisa ser 100%.`);
  }

  if (parsed.some((entry) => entry.weight.greaterThan(1))) {
    throw new MonthEditError("Nenhum peso pode ultrapassar 100%.");
  }

  return parsed;
}

/**
 * Rentabilidade de uma classificação (spec 079), pelo indexador da subclasse:
 * % do CDI no pós-fixado, taxa ao ano no prefixado.
 */
export function parseAllocationRate(subclass: string, raw: string | null) {
  if (raw === null || raw.trim() === "") {
    return null;
  }

  const indexer = indexerOfSubclass(subclass);

  if (!indexer) {
    throw new MonthEditError("Só as classificações pós-fixadas ou prefixadas têm rentabilidade.");
  }

  try {
    return indexer === "CDI" ? parseCdiPercent(raw) : parseFixedRate(raw);
  } catch (error) {
    throw new MonthEditError(error instanceof Error ? error.message : "Revise a rentabilidade.");
  }
}

/**
 * Regras do rateio (spec 068, que substituiu a lista aberta da spec 035):
 * classe, subclasse e resgate vêm da lista fixa da planilha, dependentes entre
 * si. Uma classificação antiga que a posição já tinha continua aceita como
 * está, para editar outros atributos sem reclassificar o passado.
 */
export function assertAllocationRules(
  allocations: { assetClass: string; subclass: string; duration: string }[],
  legacy: { assetClass: string; subclass: string; duration: string }[] = [],
) {
  const sameAs = (left: (typeof allocations)[number], right: (typeof allocations)[number]) =>
    left.assetClass === right.assetClass && left.subclass === right.subclass && left.duration === right.duration;

  for (const allocation of allocations) {
    const issue = classificationIssue(allocation);

    if (issue && !legacy.some((entry) => sameAs(entry, allocation))) {
      throw new MonthEditError(`${issue} Escolha uma opção da lista.`);
    }
  }
}

export function normalizeStrategy(value: string | null) {
  const trimmed = value?.trim() ?? "";

  if (trimmed.length > MAX_STRATEGY_LENGTH) {
    throw new MonthEditError("A estratégia informada é longa demais.");
  }

  return trimmed === "" ? null : trimmed;
}

export function requireName(value: string, maxLength: number, field: string) {
  const name = cleanName(value);

  if (!name || name.length > maxLength || !normalizeKey(name)) {
    throw new MonthEditError(`Informe ${field} com até ${maxLength} caracteres.`);
  }

  return name;
}

export function parseMaturityDate(value: string | null) {
  if (!value) {
    return null;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;

  if (!date || date.toISOString().slice(0, 10) !== value || date.getUTCFullYear() < 2000 || date.getUTCFullYear() > 2100) {
    throw new MonthEditError("Informe um vencimento válido.");
  }

  return date;
}

export function normalizeLabel(value: string, field: string) {
  const trimmed = value.trim();

  if (!trimmed || trimmed.length > MAX_LABEL_LENGTH) {
    throw new MonthEditError(`Informe uma ${field} válida em cada classificação.`);
  }

  return trimmed;
}

export function parseNonNegative(raw: string) {
  const value = parseDecimal(raw);

  if (!value || value.isNegative()) {
    throw new MonthEditError("Use apenas valores numéricos maiores ou iguais a zero.");
  }

  if (value.decimalPlaces() > 12 || value.precision() > 30) {
    throw new MonthEditError("Um dos valores excede o limite de precisão permitido.");
  }

  return value;
}

export function parsePositive(raw: string, maxDecimals = 10) {
  const value = parseDecimal(raw);

  if (!value || !value.greaterThan(0)) {
    throw new MonthEditError("Use apenas valores numéricos maiores que zero.");
  }

  if (value.decimalPlaces() > maxDecimals || value.precision() > 24) {
    throw new MonthEditError("Um dos valores excede o limite de precisão permitido.");
  }

  return value;
}

export function parseDecimal(value: string) {
  const trimmed = value.trim().replace(/\s/g, "");
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;

  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    return null;
  }

  try {
    return new Decimal(normalized);
  } catch {
    return null;
  }
}

/**
 * Dia de uma movimentação registrada agora numa competência: hoje, no mês
 * corrente; o último dia do mês, num mês passado aberto de novo.
 */
export function transactionDay(referenceDate: Date, now = new Date()) {
  const today = calendarDay(now);
  const last = lastDayOf(referenceDate);
  return today.getTime() > last.getTime() ? last : today < referenceDate ? referenceDate : today;
}

/** Dia como DD/MM/AAAA, nas mensagens. */
export function formatDay(day: Date) {
  const [year, month, date] = toDateKey(day).split("-");
  return `${date}/${month}/${year}`;
}
