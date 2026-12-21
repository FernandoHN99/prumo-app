import { MIN_PASSWORD_LENGTH } from "@/modules/auth/password-rules";

// Avisos do login, do cadastro e da redefinição de senha (specs 050 e 106).

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
  USER_ALREADY_EXISTS: "Já existe uma conta com este e-mail. Entre com ela.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Já existe uma conta com este e-mail. Entre com ela.",
  PASSWORD_TOO_SHORT: `A senha precisa de pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
  INVALID_EMAIL: "Digite um e-mail válido.",
  INVALID_TOKEN: "Este link é inválido ou já expirou. Peça um novo.",
};

export function describeAuthError(
  error: { code?: string; message?: string; status?: number } | null,
  fallback = "Não foi possível entrar agora. Tente de novo.",
) {
  if (!error) {
    return fallback;
  }
  if (error.status === 429) {
    return "Muitas tentativas seguidas. Espere um pouco e tente de novo.";
  }
  return (error.code && MESSAGES[error.code]) ?? error.message ?? fallback;
}
