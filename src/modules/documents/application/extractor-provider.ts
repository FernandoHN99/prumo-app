import { ExtractionError, type DocumentExtractor } from "@/modules/documents/domain/extractor";
import { GeminiExtractor } from "@/modules/documents/infrastructure/ai/gemini";

// Escolhe o provedor de IA pela configuração (spec 101). Trocar de provedor é
// acrescentar um adaptador aqui e mudar AI_PROVIDER; nenhuma regra de documento
// conhece o Gemini.

export function getDocumentExtractor(env: Record<string, string | undefined> = process.env): DocumentExtractor {
  const provider = env.AI_PROVIDER?.trim() || "gemini";

  if (provider === "gemini") {
    const apiKey = env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      throw new ExtractionError("NOT_CONFIGURED", "A leitura de holerites por IA não está configurada (falta a GEMINI_API_KEY).");
    }

    // GEMINI_API_BASE só existe para os testes locais contra um servidor falso.
    return new GeminiExtractor({ apiKey, model: env.GEMINI_MODEL, baseUrl: env.GEMINI_API_BASE });
  }

  throw new ExtractionError("NOT_CONFIGURED", `Provedor de IA desconhecido: ${provider}.`);
}
