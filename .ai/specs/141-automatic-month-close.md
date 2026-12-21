# 141 — Fechamento e criação automáticos da competência

Estado: **implementada e conferida em 2026-12-16** (unitários, integração no schema `teste`, e2e da tela), na `dev`
local; **sem publicação**. É o piloto do padrão de camadas da [spec 142](142-clean-architecture-study.md).
Origem: pedido do usuário em 2026-12-16: a competência deve fechar sozinha no último dia do mês, com os valores desse
dia, e não no dia em que ele faz a atualização (em geral até o dia 5 do mês seguinte).

## Antes (fatos observados no código)

- **Quem fechava.** Só a virada (`ensureMonthsUpToDate`), quando o usuário abria o app e confirmava a criação do mês
  novo ([spec 078](078-overview-allocation-tabs-and-touch-charts.md)), e o botão da linha do tempo (`setMonthOpen`,
  [spec 034](034-open-closed-months.md)). O job de cotações não fechava nada.
- **Cotações de mercado.** O job (`sync-quotes.ts`) só reprecifica a competência do mês corrente de cada usuário: um
  mês passado em rascunho fica com o último preço gravado enquanto era o corrente.
- **Rendimento automático.** `syncCdi` recalcula também os rascunhos passados, mas `valueCdiPositions` nunca passa do
  fim da competência (`nextMonthStart`): o saldo de um mês passado **não** continua andando, só completa dias de taxa
  que faltavam. (Correção de 2026-12-16: a primeira leitura do agente dizia o contrário.)
- Na prática, o mês já ficava perto do valor do último dia; o que dependia do usuário era **fechar e criar o mês**.

## Decisões do usuário (2026-12-16)

- D1. O fechamento vale pelo **último dia do mês**: ativo cotado pela última cotação registrada até o último dia (fim
  de semana ou feriado pegam o último pregão); rendimento automático até o fim do mês; os demais com o valor que consta.
- D2. Um mês **reaberto** à mão continua como hoje: fica aberto até o usuário fechá-lo; o automático não o fecha.
- D3. A **criação do mês novo também é automática** (substitui a pergunta da spec 078).
- D4. O aviso aparece **em qualquer tela de Investimentos**, na primeira abertura depois da criação, e some com o OK.
- D5. Piloto do padrão novo da spec 142.

## Como ficou

- **Modelo** (migração `20261216164548_month_auto_close`): `portfolio_months.closed_at` (primeira vez que o mês foi
  fechado, por qualquer caminho), `auto_created_at` e `creation_notice_seen_at`. A migração marca `closed_at` em todo
  mês fechado e em todo rascunho que tem um mês depois dele (reaberto à mão). O rascunho que é o último mês da conta
  fica sem a data: se já passou (conta que ainda não virou), o job o fecha pelo último dia. A primeira versão marcava
  todo mês anterior ao corrente; a conferência com a conta de teste (último mês out/26, nunca virado) mostrou que ela
  deixaria esse mês aberto para sempre. O fechamento pela linha do tempo e pelo MCP grava `closed_at`
  na primeira vez; reabrir não o apaga.
- **Caso de uso** `RollMonthsUseCase` (`portfolio/application/use-cases/roll-months.ts`): dentro de uma transação,
  fecha cada rascunho passado sem `closed_at` (rendimento até o dia 1 do mês seguinte; última `daily_quotes` até o
  último dia, gravada em `market_quotes` do mês e nas posições, com o câmbio; cotação digitada à mão e símbolo sem
  cotação ficam como estão) e cria os meses que faltam, cada um a partir do anterior já fechado. Um mês do meio,
  criado depois de encerrado (job parado), também fecha. Idempotente. Avisos: `GetRolloverNoticeUseCase` e
  `AcknowledgeRolloverNoticeUseCase`.
- **Quem chama** (mesmo caso de uso, usuário como parâmetro da fábrica `composition/month-rollover.ts`):
  - o job (`syncQuotes`, antes das cotações) para cada conta com Investimentos e ao menos uma competência
    (`month-rollover-job.ts`, sem sessão); as linhas do registro dizem o que fechou e criou;
  - a checagem de abertura do app, se o job ainda não virou (automático, com aviso);
  - o MCP `virar_mes` e a primeira competência pela tela (pedidos, sem aviso).
- **Tela**: `MonthRolloverNotice` no topo de Investimentos: "Competência de dezembro de 2026 criada", "Nov/26 foi
  fechada com os valores de 30/11/2026…", botão OK (fechar também conta). O toast de criação só sobra para meses
  passados que repetiram cotação.
- **Backup**: `closedAt` viaja no arquivo; os dois campos do aviso não. Arquivo sem o campo restaura como "já fechado"
  ([formato](../../docs/backup-format.md)).
- `scopedPrisma` saiu de `user-db.ts` para `src/lib/scoped-prisma.ts`, sem dependência da sessão, para o job.

## Verificação (2026-12-16)

- `pnpm check`; unitários: 476 (12 novos em `tests/unit/month-rollover.test.ts`, com repositórios em memória:
  feriado no último dia, dia 1 × dia 5 iguais, idempotência, mês reaberto, cotação à mão, job parado por meses, conta
  nova, aviso e OK).
- Integração no schema `teste`: 212 (3 novos em `tests/integration/month-auto-close.test.ts`: adaptadores do Prisma,
  aviso por usuário, reabrir e fechar à mão, backup sem `closedAt`), 4 pulados já conhecidos.
- e2e `month-rollover.spec.ts` reescrito para o aviso: 9 de 9 em `desktop-chrome` e `mobile-chrome`, contra um
  servidor no schema `teste`.
- Fluxo real, sem resposta simulada, na conta de teste do schema `teste` (último mês out/26, nunca fechado): ao abrir
  Posições no celular, o app fechou out/26 com a última cotação diária até 31/10 (BTC e VOO conferidos), criou e
  fechou nov/26, criou dez/26 aberto e mostrou "2 competências criadas"; o OK em tela larga gravou o aviso como visto
  nos dois meses, e recarregar não o mostrou de novo.

## Na publicação (pede aprovação)

- A migração roda no build da Vercel; ela só acrescenta colunas e preenche `closed_at`.
- O job das cotações já chama a virada; a função do Neon precisa ser republicada (`pnpm jobs:build` e `neon deploy`) ou
  o GitHub Actions ligado (F3 da spec 142), senão a virada só acontece na abertura do app.

## Critérios de aceite

- [x] No primeiro job depois da meia-noite do dia 1 (São Paulo), o mês anterior fica REVIEWED com cotações e
  rendimentos do último dia, e o mês novo existe, sem depender de o usuário abrir o app.
- [x] Rodar o fechamento no dia 1 ou no dia 5 dá os mesmos valores.
- [x] Um mês reaberto não é fechado pelo job.
- [x] O usuário vê o aviso da criação até dar OK, em qualquer tela de Investimentos.
