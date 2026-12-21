// Leitura de documentos por IA (spec 101). A IA só interpreta o texto de um
// documento e devolve dados no schema pedido: quem valida, confere e grava é a
// aplicação. Esta é a interface entre o domínio e o provedor, para trocar o
// Gemini por outro sem mexer nas regras de cada tipo de documento.

/** Schema JSON da resposta pedida ao modelo. */
export type JsonSchema = Record<string, unknown>;

export type ExtractionRequest = {
  /** O que o modelo deve fazer, em português. */
  instructions: string;
  /** Texto do documento, já sem os dados pessoais. */
  text: string;
  /** Schema JSON da resposta. */
  schema: JsonSchema;
};

export type ExtractionResponse = {
  /** O JSON devolvido, ainda não confiável: o chamador valida. */
  data: unknown;
  provider: string;
  model: string;
};

export type ExtractionErrorCode =
  | "NOT_CONFIGURED"
  | "LIMIT_REACHED"
  | "UNREADABLE_DOCUMENT"
  | "UNSAFE_TEXT"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "PROVIDER_ERROR"
  | "BAD_RESPONSE";

/** Falha da leitura, com um código estável e uma mensagem que o usuário pode ler. */
export class ExtractionError extends Error {
  constructor(
    readonly code: ExtractionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

export interface DocumentExtractor {
  readonly provider: string;
  readonly model: string;
  extract(request: ExtractionRequest): Promise<ExtractionResponse>;
}
