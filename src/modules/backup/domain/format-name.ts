// Nome dos formatos de backup. O app se chamava "meu-portfolio" e hoje é o Prumo: os arquivos novos saem com o
// prefixo `prumo-`, e os exportados antes da troca (prefixo `meu-portfolio-`) continuam sendo aceitos na
// restauração, lidos como o formato de hoje.

export const BACKUP_FORMAT_PREFIX = "prumo";
const LEGACY_BACKUP_FORMAT_PREFIX = "meu-portfolio";

/** O formato de um arquivo, com o prefixo antigo trocado pelo de hoje; o que não for texto volta como veio. */
export function currentFormatName(format: unknown): unknown {
  return typeof format === "string" && format.startsWith(`${LEGACY_BACKUP_FORMAT_PREFIX}-`)
    ? `${BACKUP_FORMAT_PREFIX}${format.slice(LEGACY_BACKUP_FORMAT_PREFIX.length)}`
    : format;
}
