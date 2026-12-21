// Regras da senha compartilhadas entre o servidor e a interface (specs 050 e 106).
// Sem dependências: o navegador também importa este arquivo.

export const MIN_PASSWORD_LENGTH = 10;

/**
 * Confere a senha nova e a repetição dela antes de enviar. Devolve o aviso a mostrar
 * ou `null` quando está tudo certo. A comparação é exata (maiúsculas e espaços valem).
 */
export function checkNewPassword(password: string, confirmation: string): string | null {
  if (!password || !confirmation) {
    return "Preencha a nova senha nos dois campos.";
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `A senha precisa de pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  if (password !== confirmation) {
    return "As duas senhas não são iguais.";
  }
  return null;
}
