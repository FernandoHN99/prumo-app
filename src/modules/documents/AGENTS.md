# Armazenamento de documentos

Só o armazenamento privado de arquivos ([spec 103](../../../.ai/specs/103-income-document-attachments.md)): `FileStorage`
(`application/file-storage.ts`, `domain/storage.ts`), com disco no desenvolvimento e R2 em produção, escolhido por
`getFileStorage()`; o bucket nunca é público e o navegador nunca recebe o endereço dele (uma rota autenticada repassa
os bytes). `domain/redaction.ts` limpa identificadores (CPF, conta, e-mail, telefone) de textos antes de gravar.

**Não há IA dentro do app** ([spec 143](../../../.ai/specs/143-no-in-app-ai-photo-delete-mcp-parity.md)): a leitura de
documentos por provedor externo foi removida, e a IA trabalha pelo MCP. Se um dia voltar, o padrão a seguir (porta no
domínio, adaptador na infraestrutura, a IA só transcreve, redação que falha fechada, log sem conteúdo) está na spec 143.
