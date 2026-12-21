import { UseCaseError } from "@/core/use-case-error";
import { normalizeText } from "@/modules/family-expenses/domain/ledger";

// Regras puras de Gastos familiares (specs 082, 083 e 087): nomes de pessoas, mensagens e o prazo do desfazer.

export class FamilyEditError extends UseCaseError {
  readonly code = "FAMILY_EDIT";
}

export const UNDO_TTL_MS = 10 * 60 * 1000;

export const ENTRY_NOT_FOUND = "Lançamento não encontrado. Atualize a página e tente de novo.";
export const CONTACT_NOT_FOUND = "Pessoa não encontrada. Atualize a página e tente de novo.";
export const UNDO_EXPIRED = "Não é mais possível desfazer esta alteração.";

/** Nome da pessoa como fica gravado: espaços simples e a chave sem caixa nem acento. */
export function contactName(raw: string) {
  const name = raw.trim().replace(/\s+/g, " ");
  return { name, normalizedName: normalizeText(name) };
}
