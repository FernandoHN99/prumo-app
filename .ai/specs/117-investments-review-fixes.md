# 117 — Correções da revisão de Investimentos

Estado: **implementada e conferida localmente em 2026-11-18** (na `dev`, código no commit `bedf492`, **sem publicação**; duas migrações novas,
aplicadas só no schema `teste`). Falta o usuário aprovar a publicação (as migrações entram pelo build do deploy; o job agendado do
Neon precisa ser reconstruído para levar a trava e o fuso) e conferir com os dados reais.
Origem: `/code-review` nível high sobre a área de Investimentos (schema, cálculos, MCP e chamadas), pedido do usuário em
2026-11-18: "pode ajustar tudo, deixe tudo anotado e siga". Os achados estão no relatório da revisão.

## Objetivo

Fechar os dez achados da revisão sem mudar nenhuma regra de cálculo nem nenhuma tela. Três deles são de integridade
(saldo, lote do MCP e banco), três de contrato e erro (MCP), dois de tempo e estado (fuso e desfazer), um de leitura
repetida e um de documentação.

## Fatos observados

- **Saldo sem trava.** `recomputePosition` (`src/modules/portfolio/application/position-transactions.ts`) lê a quantidade
  e grava o total absoluto. Nenhuma gravação de mês segura lock (`SELECT … FOR UPDATE`) nem advisory lock; só a virada e o
  padrão de cotações usam advisory lock. A reprecificação das cotações (`sync-quotes.ts`, UPDATE cru) e o job de CDI
  (`syncCdi`, sem transação) escrevem na mesma posição. Duas gravações concorrentes podem perder o efeito uma da outra.
- **Lote do MCP em paralelo.** `handleRpcBody` (`src/modules/mcp/application/server.ts`) executa os itens de um lote com
  `Promise.all`, inclusive escritas.
- **Banco sem CHECK nas tabelas de Investimentos.** Nenhuma migração cria CHECK em `positions`, `position_transactions`,
  `portfolio_months`, `position_allocations` ou `allocation_targets`. Recebimentos e Gastos têm 25.
  Dados de produção (leitura pelo MCP `portfolio`, 2026-11-18): `quantity`, `openingQuantity`, `totalBrl` e
  `calculatedIncomeBrl` com mínimo 0; aporte, retirada e saldo inicial com valor mínimo positivo; `INCOME` com valor
  negativo existe (acerto de liquidação, spec 059); pesos de 0,08 a 1; metas de 0 a 1; tolerância 2; competências no dia 1.
- **Erro mascarado.** `getOverviewData`, `getAllocationOverview`, `getPortfolioMonths` e `getPositionHistory` capturam
  qualquer exceção e devolvem nulo ou lista vazia. O MCP responde "Não há competências na carteira."
- **Dinheiro em float.** `OverviewData` e `AllocationOverview` expõem valores em `number` (somas e subtrações em ponto
  flutuante). O MCP (`toPlain`) devolve número, e as instruções do servidor dizem que dinheiro vem como texto.
- **Relógio do processo.** `calendarDay` (`src/modules/quotes/domain/calendar.ts`) usa `getFullYear/getMonth/getDate` locais;
  `syncCdi` (`cdi-positions.ts`) escolhe o mês corrente do mesmo jeito. Na Vercel o processo roda em UTC: às 21h de
  Brasília do último dia do mês, o app já trata o mês seguinte como corrente.
- **Desfazer em memória.** `undoStore` (`month-editing.ts`) é um `Map` em `globalThis`. Em instâncias diferentes, ou depois
  de um reinício, o desfazer some. As gravações do MCP, que não têm desfazer, também guardam retratos do mês.
- **Leitura repetida.** A home lê o histórico três vezes (`getMonthContext` → `getPortfolioMonths`, `getOverviewData`,
  e dentro dele `getAllocationOverview`). A página de posição carrega as alocações de todas as posições do mês só para somar
  as classes.
- **Operador `diferente`.** `conditionFor` (`src/modules/mcp/domain/query.ts`) gera `{ not: valor }`, que em SQL descarta
  linhas com valor nulo.
- **Catálogo do MCP.** A descrição de `TargetPlan` diz "com a data em que passam a valer", e o modelo não tem essa coluna.
  O achado dizia também que `salvar_metas_alocacao` "substitui sem remover chaves omitidas", mas isso está **errado**:
  `saveTargetPlan` já recusa envio com chave faltando ou sobrando ("As metas enviadas não correspondem às categorias do
  plano."). Só a descrição precisa mudar.

## Decisões

1. **Trava por competência.** Toda transação que altera posições de um mês começa com `lockMonths` (um
   `SELECT id FROM portfolio_months WHERE id = ANY(…) ORDER BY reference_date FOR UPDATE`). Vale para `withUndo`,
   `undoChange`, `setMonthOpen`, a virada (fonte), a reprecificação das cotações e o job de CDI (cada rodada em
   transação, com o rendimento buscado antes, fora da transação). Ordem fixa por data, com o id como desempate, evita impasse entre meses. A reprecificação trava antes de qualquer
   escrita de cotação, porque a inclusão de um ticker novo grava a cotação do mês dentro da trava do mês: travar depois
   deixaria as duas transações esperando uma pela outra. Protocolo, depois da revisão
   independente do Codex: primeiro os bloqueios consultivos (`MONTH_ROLLOVER_LOCK_KEY` na virada, na clonagem e na
   restauração), depois as competências numa **única aquisição ordenada**. A virada trava de uma vez a origem e os
   rascunhos antigos que ela fecha no fim (travar a origem e só depois esperar um rascunho mais antigo fazia um ciclo com o
   job de CDI); a restauração trava todos os meses do usuário antes de apagar qualquer linha (ela apagava posições antes
   dos meses, a ordem inversa da do job); a clonagem serializa com a virada e a restauração e usa o mesmo mês para fechar o
   CDI e copiar, recusando se a origem mudou.
   Trava por mês e não por posição: as edições de um mês são poucas, e a trava por mês também torna a fotografia do
   desfazer consistente.
2. **Lote do MCP sequencial.** Os itens de um lote rodam em ordem, um depois do outro.
3. **CHECK nas tabelas de Investimentos** (migração `20261118100100_investment_checks`): quantidades e valores
   não negativos; valor de aporte, retirada e saldo inicial positivo (o rendimento pode ser negativo); câmbio e US$
   positivos quando informados; dia 1 da competência; pesos de rateio e metas entre 0 e 1; tolerância entre 0 e 20.
   A soma dos pesos e das metas continua na aplicação, que já faz essa conferência; uma regra de soma no banco exigiria
   trigger e não foi feita.
4. **Erros propagam.** Os quatro leitores deixam de engolir exceção: erro de banco vira erro do pedido. Nulo continua
   significando "sem dados" (sem competência, ou competência sem posições). O MCP separa os dois casos e, no erro, a
   resposta é a genérica de execução (`isError`). Pedir uma competência que não existe deixa de devolver a mais recente em
   silêncio: a resposta lista as que existem.
5. **Dinheiro: cálculo em Decimal, texto no MCP.** As variações e as somas por classe são feitas em `Prisma.Decimal` e só
   viram número na borda da tela, como hoje. Na visão geral e na alocação do MCP, cada valor em reais vai como texto com
   duas casas (`"1234.56"`); percentuais e cotações continuam numéricos. O mapeamento é explícito, por tipo, para o
   compilador acusar campo esquecido.
6. **Fuso de negócio.** `calendarDay` e `currentReferenceMonth` passam a usar o dia e o mês do relógio de
   `America/Sao_Paulo` (`Intl`), independentemente do fuso do processo. `syncCdi` usa `currentReferenceMonth`. Fora
   desta spec: `src/lib/competence.ts` e `get-overtime-view.ts` (Recebimentos e Gastos), e os valores padrão de data nos
   formulários (que usam o relógio do navegador, do usuário); ficam para uma spec própria.
7. **Desfazer no banco.** Nova tabela `portfolio_undo_entries` (operacional, como `sessions`: fora do backup e do MCP).
   A entrada guarda a fotografia com `Decimal` e `Date` codificados (`{"$decimal": …}`, `{"$date": …}`) e volta
   tipada. Consumir é apagar na mesma transação da restauração, com conferência de quantas linhas saíram: se a
   restauração falhar, a entrada continua valendo. As entradas vencidas do usuário são apagadas em cada gravação.
   As gravações do MCP (`runAsUser(…, { undo: false })`) não guardam entrada, e o job agendado apaga as vencidas de todos os
   usuários (`pruneExpiredUndoEntries`), para quem parou de editar não deixar a última fotografia para sempre.
8. **Leitura única.** `getPortfolioMonths` soma as posições por competência com `groupBy` (sem trazer as posições).
   `getOverviewData` usa a competência que já carregou e a função pura `buildAllocationOverview` (extraída de
   `getAllocationOverview`), sem consultar de novo. A página de posição soma as classes no banco
   (`position_allocations × total_brl` agrupado por classe, com o usuário conferido na consulta).
9. **`diferente` com nulo.** Para colunas anuláveis, `diferente` vira `OR(not valor, é nulo)`. O modelo de execução do
   Prisma não diz se a coluna é opcional (não traz `isRequired`); a anulabilidade vem do texto do esquema que o próprio
   cliente embute (`_engineConfig.inlineSchema`, interno como `_runtimeDataModel`; `readNullableFields`), com teste que
   confere o formato a cada atualização da biblioteca. `equals: null` numa coluna obrigatória é recusado pelo Prisma, por
   isso o ramo nulo só entra nas colunas opcionais.
10. **Catálogo.** Sai "com a data em que passam a valer" da descrição de `TargetPlan`; `salvar_metas_alocacao` passa a
   dizer que é preciso enviar todas as metas do plano (chave faltando ou sobrando é recusada) e que a tolerância é
   gravada junto.

## Fora do escopo

- Telas: nenhuma mudança visual. Se a tela de posição, a home ou a alocação mudarem de comportamento num erro de banco,
  é consequência da decisão 4 e aparece na verificação.
- Implantar na produção: a migração e o deploy pedem aprovação do usuário.
- Commit: nenhum. As mensagens sugeridas vão na entrega.
- Os itens de `competence.ts` e dos formulários (decisão 6).

## Plano

Fase 1 — **integridade** (feita): `lockMonths` nas transações de escrita e no job; lote sequencial; migração de CHECK.
Fase 2 — **desfazer no banco** (feita): tabela, codificação, `undoChange` e `withUndo` sobre ela; MCP sem desfazer.
Fase 3 — **leitura e contrato** (feita): erros propagam; leitura única; dinheiro em Decimal e texto no MCP; `diferente` com nulo;
descrições do catálogo.
Fase 4 — **tempo** (feita): fuso de negócio em `calendar.ts` e no job de CDI.
Fase 5 — **testes e documentos** (feita): unitários, integração no schema `teste` (concorrência, desfazer entre chamadas, CHECK),
este arquivo, `.ai/context/current-state.md` (seção Investimentos), `docs/backup-format.md` (tabela operacional fora do
backup), `.ai/specs/README.md`; revisão em voltas.

## Verificação

Em 2026-11-18, no schema `teste` (nunca no `public`) e no servidor `mcp-teste` (porta 3140):

- `pnpm typecheck` e `eslint src tests` sem erros. O `pnpm lint` inteiro falha por 23 erros que já existiam em
  `.agents/skills/security-audit/*.cjs` (do trabalho da spec 118, em outro chat), fora desta spec.
- Unitários: 344 passam (337 antes, mais os 7 de `tests/unit/investments-review.test.ts`: fuso de São Paulo, `diferente`
  com nulo, nulabilidade lida do cliente real, codificação do desfazer, dinheiro em texto no MCP). O teste do job do Tesouro
  ganhou a trava no cliente falso e a ordem "trava antes do UPDATE das posições".
- Integração no schema `teste`: 128 passam, nenhum pulado. Os 10 novos (`tests/integration/investments-review.test.ts`) cobrem
  8 aportes simultâneos na mesma posição, lote do MCP em ordem, ausência de desfazer nas gravações do MCP, desfazer no banco
  (dono, uma vez só, duas chamadas ao mesmo tempo, vencido, mudança posterior sem gastar a entrada), os CHECK, `diferente`
  com nulo, o contrato do MCP e os totais somados pelo banco. **O teste de concorrência pega o defeito**: com a trava
  desligada, três rodadas seguidas deram saldo 1020, 1030 e 1050 em vez de 1080; com a trava, 1080.
- **Revisão independente do Codex** (`adversarial-review`, somente leitura, numa cópia descartável fora do repositório com só
  os 28 arquivos da spec, sem `raw_file`, `backups` nem `.data`): veredito "precisa de atenção", três achados médios, todos
  de ordem de travas e todos confirmados no código: virada × job de CDI, restauração × job de CDI e clonagem trocando de
  origem depois de travar. Corrigidos como descrito na decisão 1. `tests/integration/month-lock-order.test.ts` (3 testes,
  com barreira: uma transação segura um mês como o job de CDI e a operação roda no meio dela) prova os dois primeiros:
  com a ordem antiga a virada e a restauração falham com "Transaction failed due to a write conflict or a deadlock"; com a
  correção, passam. O da clonagem é de sanidade (uma clonagem de cada vez, sem mês duplicado nem copiado pela metade); ele
  não distingue a ordem antiga porque o mês corrente real limita a segunda clonagem. Nos demais pontos pedidos (escopo por usuário do SQL cru, desfazer no banco, CHECK contra dados
  legítimos, contrato do MCP, fuso e leitores que propagam erro) o Codex não apontou problema, o que não os prova.
- Dados reais, só por leitura (MCP `portfolio`): nenhuma linha viola os CHECK (mínimos de quantidade e valores iguais ou
  acima de zero, aporte, retirada e saldo inicial positivos, pesos de 0,08 a 1, metas de 0 a 1, tolerância 2, todas as
  competências no dia 1). Os 11 arquivos de `backups/` também não têm linha que viole.
- e2e (desktop Chrome, conta E2E com a carteira de demonstração, out/2024 a out/2026): `home` 10/10, `month-rollover` 5/5,
  `position-transactions` 7/7, `target-settings-adjustments` 5/5 (2 pulados: gesto de toque, só no perfil de celular),
  `quotes-page` 2/5 (3 pulados: editar cotações pede o mês corrente aberto).
- e2e depois das correções do Codex (desktop Chrome): `month-rollover` 5/5 e `backup` 9 passam, **2 pulados** (o modal de
  exportar por áreas e a importação pela tela numa conta nova; não verifiquei o motivo do salto). Por isso a restauração do
  backup foi exercitada pelo teste de integração de `month-lock-order.test.ts` (restaura o próprio arquivo com outra
  transação segurando o mês) e não pela tela.
- Na tela, com a sessão do usuário E2E: Visão geral e página da posição (Bitcoin) em 1440 px e em 390 px, sem erro de
  console nem resposta 5xx; os números da Visão geral batem (R$ 347.245, +3,02% no mês, +19,55% em 12 meses). Fluxo real
  de movimentar e desfazer na "Conta Nubank": ao registrar o aporte, `portfolio_undo_entries` passou de 0 a 1 linha; ao
  clicar em Desfazer, voltou a 0, o aporte sumiu e `quantity = total_brl` (R$ 24.129,38, o mesmo da Visão geral).
- Falhas e2e que **não vêm desta spec**, por dados: `overview-adjustments` (3: esperam histórico desde Out/23 e uma meta
  "IPCA · Curto" sem posição; a demonstração começa em Out/24), `position-history` e `position-form` (8: procuram "Bitcoin 01",
  "Porquinho", "Itaú" e "LCI BRB - Set/26", ativos da conta real). Não rodei num baseline limpo da conta real.
- **Não conferido**: a migração e o job reconstruído na produção (nada foi publicado); os perfis de celular e Safari no
  e2e (só olhei o celular em captura); o desfazer em duas instâncias reais (o ganho está em ele não depender mais da memória
  do processo, e o teste de integração lê a entrada pelo banco); `src/lib/competence.ts`, `get-overtime-view.ts` e os
  valores padrão de data dos formulários seguem no relógio do processo ou do navegador; o desfazer de Gastos familiares e de
  Recebimentos segue em memória.
- Correção de um achado: o relato dizia que `salvar_metas_alocacao` "não remove chaves omitidas". Estava errado: o app já
  recusa envio com chave faltando ou sobrando; só a descrição estava enganosa e foi corrigida.
