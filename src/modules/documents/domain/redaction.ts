// Dados pessoais que não devem sair do app para um provedor de IA (spec 101).
// Cada tipo de documento remove o que identifica a pessoa pelo próprio leiaute
// (nome, matrícula, banco); aqui ficam os padrões que valem para qualquer um e a
// conferência final: se ainda sobrar um identificador, a leitura é recusada em
// vez de enviar.

const CPF = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
/** Número de conta com dígito, como 71119248-7. O CNPJ (0001-61) não casa. */
const ACCOUNT = /\b\d{4,}-[\dxX]\b/g;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /(?:\+55\s?)?\(?\b\d{2}\)?\s?9?\d{4}-\d{4}\b/g;

const PATTERNS: readonly [string, RegExp][] = [
  ["CPF", CPF],
  ["CONTA", ACCOUNT],
  ["EMAIL", EMAIL],
  ["TELEFONE", PHONE],
];

/** Troca os identificadores comuns por um marcador, como [CPF]. */
export function redactIdentifiers(text: string) {
  return PATTERNS.reduce((current, [label, pattern]) => current.replace(pattern, `[${label}]`), text);
}

/** Quais tipos de identificador ainda aparecem no texto (vazio: pode enviar). */
export function remainingIdentifiers(text: string) {
  return PATTERNS.filter(([, pattern]) => new RegExp(pattern.source).test(text)).map(([label]) => label);
}
