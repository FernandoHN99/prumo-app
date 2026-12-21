# 103 — PDFs anexados aos meses de Recebimentos

Estado: implementada e conferida localmente em 2026-11-03, sem commit nem publicação. Em **2026-11-04** o
usuário criou o bucket privado `meu-portfolio-anexos` no Cloudflare R2 e o token S3, e o **R2 real foi
testado** (ver "Verificação"), e as variáveis estão na Vercel, só em Production (cadastradas pelo MCP da Vercel
em 2026-11-04). As variáveis só valem no próximo deploy da `main`.
Fatia 5 do plano em [Leitura de documentos com IA e ajustes de Recebimentos](../context/document-ai-plan.md);
decisão do usuário: R2 (Cloudflare), na fatia 5. Desde a [spec 105](105-receipt-with-paid-hours.md) a leitura
e o anexo acontecem só dentro do formulário do **Novo recebimento**.

## Comportamento

- Ao **ler** o holerite, o PDF é guardado no armazenamento privado e fica **sem mês**; o formulário
  o mostra em "Anexos" com "entra ao salvar". Ao **salvar** o mês, ele é ligado a ele. Se o usuário
  desiste, o PDF sem mês é apagado depois de 24 horas (a limpeza roda na próxima leitura).
- **O mesmo PDF** (mesmo SHA-256, por usuário) não é guardado duas vezes: a leitura reconhece o
  anexo que já existe e, se ele já é de outro mês, não o toma.
- Em cada mês aberto, a lista de anexos tem **Abrir** (o app entrega o PDF) e **Remover** (some o
  anexo e o arquivo ao salvar). Excluir o mês leva os anexos; o **Desfazer** devolve o mês mas **não**
  os anexos (os arquivos já saíram).
- **Sem armazenamento configurado** (produção sem R2), a leitura continua e o PDF só não é guardado.

## Modelo

Tabela `income_documents` (migração `20261103214548_income_documents`): usuário, mês (opcional, FK
composta com o usuário), tipo (`PAYSLIP`), nome (sem pasta nem caracteres de controle, até 120),
tamanho (CHECK de 1 B a 2 MB), SHA-256, onde está (`disk` ou `r2`) e o caminho
`users/{usuário}/{id}.pdf`, que não leva o nome do arquivo. Única por (usuário, hash).
**Backup de Recebimentos, versão 6**: tabela `incomeDocuments` com esses dados (os arquivos ficam
no armazenamento, fora do backup); conferência estrita (hash, tamanho, caminho sem `..`, mês existente,
sem PDF repetido); as versões 1 a 5 entram com a tabela vazia. Restaurar um backup substitui os anexos
atuais pelos do arquivo; os arquivos que ficarem sem linha são limpos só quando o mês some.

## Armazenamento e segurança

- `FileStorage` (`documents/domain/storage.ts`): `put`, `get`, `delete`. Adaptadores: `DiskStorage`
  (pasta `.data/documents`, ignorada pelo Git; só fora de produção, ou `DOCUMENT_STORAGE_DIR`) e
  `R2Storage` (API S3 com `aws4fetch`, assinatura v4, bucket privado). O R2 é escolhido quando as
  quatro variáveis existem; configuração pela metade é erro; em produção sem R2, nenhum.
  **`DOCUMENT_STORAGE_DIR` ganha do R2**: os testes e os servidores de teste herdam as variáveis do `.env` e
  nunca podem gravar no bucket de verdade (a configuração `holerite-ia-teste` usa `.data/documents-teste`).
- **Bucket privado, sem acesso público e sem URL assinada para o navegador:** quem lê é a rota
  `GET /api/recebimentos/documentos/{id}`, que confere a sessão (o proxy responde 401 sem login),
  a concessão `INCOME` e o dono (o escopo do cliente), recusa `sec-fetch-site: cross-site` e responde o
  PDF com `cache-control: private, no-store`, `nosniff` e `content-security-policy: sandbox`.
  O servidor repassa os bytes: o endereço do armazenamento nunca chega ao navegador.
- Só entra PDF de verdade (`%PDF-`), até 2 MB e 5 páginas (a leitura confere antes de guardar).
- O R2 e a chave só existem no servidor. Na Vercel, as variáveis ficam só em Production (o Preview usa
  o banco da produção).

## O que depende do usuário

1. ~~Criar o bucket e o token S3~~ (feito em 2026-11-04: bucket `meu-portfolio-anexos`, criado pelo agente
   pelo MCP da Cloudflare, e token S3 limitado a ele, criado pelo usuário).
2. ~~Variáveis no `.env` local e na Vercel~~ (feito: `R2_ACCOUNT_ID`, `R2_BUCKET` como `encrypted`;
   `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY` como `sensitive`; só em Production). Sem elas, em produção
   nada é guardado.
3. Os valores do token passaram pelo chat; se isso incomoda, gere outro token no painel (R2 → Manage API
   tokens) e troque as linhas do `.env`.

## Verificação

- `tests/unit/storage.test.ts` (5): caminho sem `..`, o disco (gravar, ler, sobrescrever, apagar,
  inexistente), o R2 contra um S3 de mentira (caminho com bucket, assinatura `AWS4-HMAC-SHA256`, o
  segredo nunca no header, falhas viram erro, bucket e endpoint recusados) e a escolha do armazenamento.
- `tests/integration/income-documents.test.ts` (schema `recebimentos_teste`, 6): guardar, não duplicar
  e ligar ao salvar; o arquivo sem o nome no caminho; escopo por usuário (um usuário não liga nem lê o
  documento do outro); remover o anexo e excluir o mês apagam linha e arquivo; a limpeza dos PDFs sem
  mês depois de 24 h; sem armazenamento nada é guardado; backup v6 em ida e volta e conferência estrita.
- **R2 real (2026-11-04):** gravar, ler de volta idêntico e apagar pelo `R2Storage` do app; sem assinatura o
  bucket responde 400 (nenhum acesso público); o e2e do anexo passou com o servidor ligado ao R2 de verdade
  (só o Gemini era o de mentira) e o bucket ficou com 0 objetos. Teste de limpeza: ele apaga o que cria.
- `tests/e2e/payslip-pdf.spec.ts` (Chrome): o PDF lido aparece como anexo "entra ao salvar", o mês
  salvo o mostra, o link entrega o PDF (`application/pdf`, `%PDF-`, `private, no-store`), sem sessão o
  link responde 401 (conferido também com `curl`), id inválido é 404, e remover o anexo apaga o arquivo.
- Os 36 testes de integração, os 158 unitários, `pnpm check` e o build de produção passam.
