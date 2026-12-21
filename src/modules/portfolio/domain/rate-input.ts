import { Decimal } from "@/core/decimal";

// Rentabilidade digitada no rateio (specs 060 e 079): regras puras, sem banco.

/** Atributo de ativo recusado; a mensagem é a que o usuário vê. */
export class AssetAttributeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssetAttributeError";
  }
}

/** Percentual do CDI: maior que zero, até 1.000%, com até três casas (spec 060). */
export function parseCdiPercent(raw: string | null) {
  if (raw === null || raw.trim() === "") {
    return null;
  }

  const normalized = raw.trim().replace(/\s/g, "").replace("%", "");
  const text = normalized.includes(",") ? normalized.replace(/\./g, "").replace(",", ".") : normalized;

  if (!/^\d+(?:\.\d+)?$/.test(text)) {
    throw new AssetAttributeError("Informe o percentual do CDI, como 105 para 105% do CDI.");
  }

  const value = new Decimal(text);

  if (!value.greaterThan(0) || value.greaterThan(1000) || value.decimalPlaces() > 3) {
    throw new AssetAttributeError("Use um percentual do CDI maior que zero e até 1.000%, com até três casas.");
  }

  return value;
}

/** Taxa ao ano do prefixado (spec 079): maior que zero, até 100%, com até quatro casas. */
export function parseFixedRate(raw: string | null) {
  if (raw === null || raw.trim() === "") {
    return null;
  }

  const normalized = raw.trim().replace(/\s/g, "").replace("%", "");
  const text = normalized.includes(",") ? normalized.replace(/\./g, "").replace(",", ".") : normalized;

  if (!/^\d+(?:\.\d+)?$/.test(text)) {
    throw new AssetAttributeError("Informe a taxa ao ano, como 12,5 para 12,5% a.a.");
  }

  const value = new Decimal(text);

  if (!value.greaterThan(0) || value.greaterThan(100) || value.decimalPlaces() > 4) {
    throw new AssetAttributeError("Use uma taxa ao ano maior que zero e até 100%, com até quatro casas.");
  }

  return value;
}
