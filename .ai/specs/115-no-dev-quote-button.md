# 115 — Sem o botão "Atualizar cotações (dev)"

Estado: **implementada e conferida localmente em 2026-11-17** (na `dev`, sem publicação, sem migração).
Origem: pedido do usuário em 2026-11-17, ao ver o botão na Visão geral da `dev`: "remover isso aqui também, atualizar
dev não deve existir, ficar igual a produção".
Objetivo: o app da `dev` ficar igual ao da produção, sem ferramenta só de desenvolvimento na interface.

## Decisões

1. Saem o botão (`DevQuoteSyncButton`, na Visão geral, no estado vazio da carteira e nas Cotações), a rota
   `POST /api/quotes/dev-sync` e `devToolsEnabled()` (`src/lib/dev-tools.ts`), que só serviam a eles. Nenhuma
   tela executa o job de cotações.
2. As cotações seguem vindo só do job agendado (função do Neon `quotesync`, de hora em hora). Para atualizar o banco local:
   `pnpm quotes:sync` (a mesma lógica, `syncQuotes`, que o botão chamava).
3. Revisa a [spec 064](064-selic-and-dev-quotes.md) (o botão) e a [072](072-dev-branch-and-local-tools.md) (a regra de
   ferramentas só de desenvolvimento): a regra de "ficam nas duas branches atrás de `devToolsEnabled()`" deixa de
   ter o que descrever; `docs/git-workflow.md` e `docs/quote-sync-job.md` foram atualizados.

## Fora do escopo

- Mudar o job, a cadência ou a meta Selic (a lógica de `syncQuotes` e `syncSelicReference` não muda).

## Verificação

- `pnpm lint` passou e o typecheck não tem erro nos arquivos do projeto; o `tsc` ainda lista as pastas de cache
  `.next*` (ignoradas pelo Git), que guardam os tipos da rota removida até o próximo `next dev` ou build.
- e2e (desktop e iPhone, servidor `recebimentos-teste`): `settings-horizontal-overflow` passou; `quote-refresh` e
  `selic-reference` falham em asserções de dados que o schema `teste` não tem (Selic "aguardando o job" e o card da última
  atualização do mês corrente), não na ausência do botão, que é a parte alterada e passa.
- Teste unitário `selic-reference` passou sem o cenário da rota; saíram dele e do e2e `selic-reference` os cenários do
  botão, e o e2e `quote-refresh` agora exige que nenhuma tela tenha o botão "Atualizar cotações".
