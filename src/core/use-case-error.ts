/**
 * Erro esperado de um caso de uso (spec 142), devolvido em `left`. A mensagem é a que o usuário vê, em português.
 * Cada erro tem um `code` estável para quem o trata (tela, MCP, job) não depender do texto.
 */
export abstract class UseCaseError extends Error {
  abstract readonly code: string;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** A área não está configurada para o usuário (ex.: banco ausente, área desligada). */
export class UnavailableError extends UseCaseError {
  readonly code = "UNAVAILABLE";
}
