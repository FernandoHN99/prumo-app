# 119 — Auditoria das demais áreas: desempenho, código legado, documentação, cálculos e relação entre as telas

Estado: **fases 1 e 2 e as decisões 1 e 3 da fase 3 implementadas e conferidas localmente em 2026-11-18** (as decisões 1 e 3 foram
aprovadas pelo usuário depois da primeira entrega; na `dev`, **sem commit e sem publicação**). As decisões 2 e 4 e a fase 4
**aguardam o usuário** (lista em "Decisões em aberto"). Sem migração.
Origem: pedido do usuário em 2026-11-18 (`/new-task`): repetir para todas as funcionalidades a revisão que a
[spec 117](117-investments-review-fixes.md) fez em Investimentos, olhando desempenho, código legado, documentação
desatualizada, mecanismos de cálculo e como as telas se relacionam, "investigue, ajuste".

## Objetivo

Fechar o que a revisão encontra em Gastos familiares, Recebimentos (com Horas extras), Previdência, CLT × PJ, Configuração, MCP e
na moldura compartilhada, sem mudar nenhuma regra de negócio. Investimentos já passou pela spec 117; aqui só entra o que as outras
áreas compartilham com ele (cabeçalho, acesso, relógio) ou o que a 117 deixou de fora de propósito.

## Fatos observados

Medido em 2026-11-18, no banco local (`public`, dono com as quatro áreas: 84 competências, 1.012 posições, 514 lançamentos de Gastos,
23 meses de Recebimentos), chamando as mesmas funções que cada página chama, com o registro de consultas do Prisma. O roteiro está
fora do repositório; os números são consultas por tela, na passada quente, **sem** a moldura (2 consultas de concessões em toda tela)
e **sem** o cabeçalho de Investimentos (7, abaixo).

| Tela | Consultas | Resultado serializado |
|---|---:|---:|
| Visão geral | 13 | 28 KB |
| Posições | 21 | 50 KB |
| Posição (detalhe) | 39 (+1 do título da página) | 99 KB |
| Cotações | 28 | 5 KB |
| Previdência | 12 | 10 KB |
| Gastos familiares | 5 | 147 KB |
| Recebimentos | 16 | 19 KB |
| Horas extras | 10 | 69 KB |
| Configuração | 1 | 1 KB |

### Cálculos e tempo

- **A1. Mês e dia "de hoje" fora de Investimentos seguem o relógio do processo.** `currentCompetence` (`src/lib/competence.ts`) e
  `localToday` (`get-overtime-view.ts`) usam `getFullYear/getMonth/getDate` do servidor. Na Vercel o processo roda em UTC: às 23h30 de
  30/11 em Brasília (`2026-12-01T02:30Z`) a primeira devolve `2026-12` e a segunda `2026-12-01` (conferido com `TZ=UTC`). Efeitos:
  Gastos familiares abre no mês seguinte, vazio, e sugere o mês errado nos lançamentos novos; Recebimentos e Previdência trocam o
  ano e o mês correntes; em Horas extras o prazo "a vencer × em atraso" e a leitura das folhas (dias futuros) usam o dia errado. A
  spec 117 (decisão 6) já corrigiu `calendarDay` e `currentReferenceMonth` de Investimentos e deixou estes dois "para uma spec própria".
- **A2. Cálculos de Recebimentos, Previdência, Gastos e CLT × PJ sem achado.** Dinheiro em centavos inteiros (`src/lib/money.ts`) com
  conversão do decimal por texto; bruto proporcional `dias × bruto ÷ 30` arredondado por linha como na planilha; limite do PGBL de 12 %
  da renda tributável com 13º e PLR fora por padrão (`taxable`); tabelas de 2026 da calculadora conferem com os valores oficiais
  citados na spec 114. Os 344 testes unitários passam.

### Desempenho

- **B1. Cabeçalho de Investimentos.** O resumo das cotações (`getRequestQuoteRefreshSummary`) custa **7 consultas em toda navegação**
  de Visão geral, Posições, Posição e Cotações, e a checagem de abertura repete a conta. O dado muda no máximo de hora em hora.
- **B2. Acesso à área relido sem necessidade (resolvido, decisão 6).** `assertModuleAccess` chama `readUserAccess` (2 consultas) a cada chamada, sem o cache
  por pedido que `getSessionAccess` já usa. Recebimentos chama `getIncomeDb` duas vezes por página (Visão geral e horas para
  pagamento) e relê as concessões quatro vezes onde duas bastariam; Gastos e Previdência pagam 2 consultas a mais cada.
- **B3. Recebimentos monta a conciliação inteira de horas extras (resolvido, decisão 7).** (`getWorkMonthsForPayment` chama `getOvertimeView`, 10 consultas e o
  mapeamento de todos os dias) só para entregar as horas pagáveis por mês. A Previdência usa `readIncomeMonths`, que traz entradas,
  anexos e horas que ela não usa (3 das 12 consultas).
- **B4. Investimentos fora do que a 117 tratou (só a Visão geral foi unificada).** Posição: competências lidas 5 vezes, contas 5,
  instituições 6, rateios 5 (3 idênticas). Posições: competências 4, rateios 3 (2 idênticas). Cotações: a lista de competências lida
  6 vezes (4 idênticas), posições 5, ativos 4. Cada função de leitura refaz o contexto que a vizinha já leu.
- **B5. Cargas completas, sem paginação.** Gastos familiares envia os 514 lançamentos (147 KB) a cada visita; cresce linearmente.
  Aceitável hoje.
- **B6. Disco local.** Cerca de 10 GB em pastas `.next-*` de servidores de teste antigos, fora do Git.
- **B7. JavaScript enviado ao navegador.** Medido num build de produção numa pasta à parte (gzip, com os blocos compartilhados): posição
  434 KB, Recebimentos 376, Visão geral 374, Horas extras 358, Posições 286, Gastos 247, CLT × PJ 239, Configuração 235, Cotações 235,
  Previdência 190. Nenhuma tela carrega gráfico sob demanda (`next/dynamic` não é usado) e o `recharts` entra em nove componentes.
  Nenhuma tela é um ponto fora da curva; o ganho possível está nos gráficos.

### Código legado

- **C1. Dez exports sem nenhuma referência** (nem no próprio arquivo, nem em testes, roteiros ou documentos): `isOwnedModel`,
  `hasFilters`, `SeriesRequest`, `HOUR_KIND_LABELS`, `weekdayShort`, `describeAsset`, `PositionValueKind`, `maturityHint`,
  `TREASURY_INSTRUMENT_TYPE` e `fetchTreasuryPrice`. (`REFERENCE_YEAR` e `SIMPLES_ANNUAL_LIMIT`, da calculadora, também não têm uso,
  mas documentam a tabela de 2026; ficam.)
- **C2. Renomear e excluir uma pessoa de Gastos familiares só existe pelo MCP.** `ContactsDialog` e as ações `createFamilyContactAction`,
  `renameFamilyContactAction` e `deleteFamilyContactAction` nunca foram ligados a uma tela desde a spec 082 (a pessoa nova entra pelo
  formulário do lançamento). A 116 deixou o código parado.
- **C3. Áreas dependem da interface de Investimentos.** `portfolio/ui/edit-dialogs` é importado por Recebimentos (11), Gastos (6),
  CLT × PJ (4), Previdência (2), Backup (3) e Login (5); `portfolio-format`, `edit-toast`, `use-touch-tooltip` e os filtros
  múltiplos também. `portfolio` e `quotes` se importam nos dois sentidos (27 e 14 imports), em boa parte por `quotes/domain/calendar`.
- **C4. Colunas sem uso** `income_months.net_income` e `meal_voucher` (spec 107 as guardou de propósito, em duas etapas).
- **C5. `pnpm check` está vermelho desde o commit `c1501f2`:** o ESLint lê os quatro scripts `.cjs` do Security Audit em
  `.agents/skills/security-audit/` (23 erros e 1 aviso), que são de terceiros. O `tsc` e os 344 unitários passam.

### Documentação

- **D1.** `README.md` (última edição em 2026-10-04) diz que, ao abrir, o aplicativo cria as competências que faltam; desde a spec 078 só
  pergunta (apenas a primeira competência do usuário novo é criada na hora).
- **D2.** `docs/README.md` não lista `backup-format.md` nem `quote-sync-job.md`, e fala no futuro ("receberá").
- **D3.** `docs/architecture.md`: "Última atualização" de 2026-10-07; "Questões ainda em aberto" já decididas (hospedagem: Vercel e
  Neon; biblioteca dos gráficos: Recharts; regras da importação, que saiu na 047); "Sequência inicial" e "primeiras áreas previstas"
  citam a importação do Excel; não há um mapa de como as áreas se relacionam.
- **D4.** `docs/backup-format.md` aponta para `047-remove-excel-import.md`, que não existe (`047-json-only-data.md`).
- **D5.** `.ai/specs/README.md`: há duas specs de número 109 (`mcp-read-only` e `ai-token-economy`) e a ordem do fim do índice é
  116, 117, 118, 115, 109.
- **D6.** `AGENTS.md` rotula como "2026-11-04" um resumo que já traz fatos de 11 a 18 de novembro.

### Como as áreas se relacionam

Verificado nas importações e nas consultas (a versão mantida está em [Decisões de arquitetura](../../docs/architecture.md)):

- Investimentos (Visão geral, Posições, Posição, Cotações) compartilha a competência da URL (`?mes=`), o cabeçalho com o resumo das
  cotações e o cookie `last-position`. As metas abrem em modal na Visão geral (`/?ajustes=1`).
- Previdência só lê: aportes das posições do tipo previdência (saldo inicial e aportes, sem transferências) e os holerites de
  Recebimentos, pelo escopo do próprio usuário, com a concessão `PENSION` (não exige `INCOME`).
- Recebimentos: o formulário "Lançar mês" lê as horas pagáveis de Horas extras e grava os pagamentos de horas; o PDF do holerite passa
  pelo módulo `documents` (Gemini) e fica no armazenamento privado.
- Gastos familiares e CLT × PJ não se ligam a nenhuma outra área (competências próprias; a calculadora não grava dados).
- Configuração reúne o backup de todas as áreas da conta (por concessão), as Conexões com o Claude e a conta. O MCP grava em
  Investimentos, Gastos e Recebimentos pela mesma camada `application/` das telas.
- O job de cotações é a única fonte de cotações, de CDI e de Selic; reprecifica a competência corrente de cada usuário.

## Decisões

1. **Fuso de negócio nas áreas pessoais.** `currentCompetence` e `localToday` passam a usar o dia do relógio de `America/Sao_Paulo`
   (`Intl`), independentemente do fuso do processo, como `calendarDay` (spec 117). A constante do fuso fica numa fonte só
   (`src/lib/competence.ts`) e `quotes/domain/calendar.ts` a reexporta. Os campos de data dos formulários seguem no relógio do
   navegador, de propósito.
2. **`pnpm check` volta a passar** ignorando `.agents/skills/**` no ESLint (scripts de terceiros, fora do código do app).
3. **Remover os dez exports sem uso** de C1. `ContactsDialog` e as três ações de pessoa ficam até a decisão de C2.
4. **Documentos:** corrigir D1 a D6, registrar o mapa de relação entre as áreas em `docs/architecture.md` e apontar para esta spec.
5. **Não mudar na primeira entrega** o que toca acesso, estrutura ou banco: ficou em "Decisões em aberto" com a recomendação.
   O usuário aprovou depois as decisões 1 e 3 da tabela, que são as 6 e 7 abaixo.
6. **Concessões lidas uma vez por pedido.** `assertModuleAccess` passa a usar `accessOf`, o cache por renderização que a moldura
   e `requireModulePage` já usavam. Fora da renderização (MCP, roteiros, rotas de API) o cache do React não guarda nada, então
   cada conferência lê o banco e a concessão revogada vale na chamada seguinte (testado). Nenhuma regra de acesso mudou.
7. **Recebimentos e Previdência leem só o que usam.** `getWorkMonthsForPayment` chama a conciliação (`reconcileOvertime`) com os
   meses sem os dias (`readWorkMonthSummaries`, sem a tabela `overtime_days`) em vez de montar a tela das Horas extras. A
   Previdência lê os holerites direto (`income_payslips`, com o mês), sem entradas, anexos nem horas, e **sem o líquido**: o
   domínio dizia que ela nunca o lê (spec 107), mas `readIncomeMonths` o levava até o navegador.

## Decisões em aberto (precisam do usuário)

| # | Item | Recomendação | Risco |
|---|---|---|---|
| 1 | B2: `assertModuleAccess` usar o cache por pedido de `accessOf` | **Feito em 2026-11-18** (decisão 6) | baixo |
| 2 | B1: resumo das cotações do cabeçalho com menos consultas ou cache curto por usuário | Fazer em spec própria, medindo antes e depois | médio |
| 3 | B3: Recebimentos sem a conciliação inteira; Previdência lendo só holerites | **Feito em 2026-11-18** (decisão 7) | baixo |
| 4 | B4: unificar as leituras de Posições, Posição e Cotações | Só se o tempo real na Vercel incomodar; a 117 acabou de revisar essa camada | médio |
| 5 | C2: Gastos familiares sem tela para renomear e excluir pessoa | Ligar o `ContactsDialog` ao botão padrão "Ajustes" (spec 116); a alternativa é apagar o código e deixar só o MCP | baixo |
| 6 | C3: mover `edit-dialogs`, `edit-toast`, `use-touch-tooltip`, filtros múltiplos e `portfolio-format` para `src/components/product`, e `calendar.ts` para `src/lib` | Fazer em spec própria, só mover arquivos, com `tsc` como prova | baixo, diff grande |
| 7 | C4: remover as colunas sem uso de `income_months` | Depois de conferir a produção; migração com aprovação | médio |
| 8 | B7: carregar gráficos sob demanda | Medir o ganho real num build antes de decidir; risco de salto de layout | médio |
| 9 | B6: apagar as pastas `.next-*` antigas (cerca de 10 GB, recriáveis) | Apagar as que nenhum servidor usa | nenhum |

## Fora do escopo

- Telas e regras de negócio: nenhuma mudança visual ou de cálculo.
- Investimentos (spec 117), exceto o que as outras áreas compartilham.
- Publicação, migração, commit e o job agendado do Neon.

## Plano

Fase 1 — **ferramentas, código e documentos** (feita): ESLint, dez exports, documentos D1 a D6 e o mapa das áreas.
Fase 2 — **fuso de negócio** (feita): `competence.ts`, `localToday`, teste unitário que não depende do fuso do processo.
Fase 3 — **desempenho e acesso**: decisões 1 e 3 da tabela feitas (decisões 6 e 7); as 2 e 4 aguardam o usuário.
Fase 4 — **estrutura e dados** (aguarda o usuário): decisões 5 a 9 da tabela.

## Verificação

Em 2026-11-18, nunca no schema `public`:

- **Antes** (linha de base): `tsc` sem erros; 344 unitários passam; `pnpm check` vermelho (23 erros e 1 aviso, todos em
  `.agents/skills/security-audit/*.cjs`); `pnpm build` passa numa pasta à parte (apagada depois).
- **Depois:** `pnpm check` verde (ESLint e `tsc`); 349 unitários passam (344 mais os 5 de `tests/unit/business-clock.test.ts`);
  integração no schema `teste`: 65 passam (`income`, `overtime`, `family-expenses`, `income-documents`, `mcp-write-family`,
  `mcp-write-income`), nenhum falha.
- **O teste do relógio pega o defeito:** com o corpo antigo de `currentCompetence` e `TZ=UTC`, 4 dos 5 testes falham (o quinto é o
  que demonstra o erro do relógio antigo); com a correção, os 5 passam com `TZ=UTC` e sem ele, e o resultado é o mesmo em cinco fusos
  do processo.
- **e2e** (Chrome desktop, servidor `recebimentos-teste` na porta 3120 sobre o schema `teste`, conta descartável com as três
  concessões, criada e apagada nesse schema): Recebimentos, Horas extras, Previdência e Gastos familiares sem falhas. Gastos
  abriu em `competencia=2026-11`, o mês corrente. Primeira rodada: 14 passaram, 16 foram pulados por falta de dados ou de
  `E2E_*_WRITES`, e 2 de Gastos falharam por a conta estar sem pessoas (esperavam `pessoa=` na URL); com duas pessoas e três
  lançamentos criados pelo próprio `createEntry`, Gastos fechou em 7 passados e 2 pulados (gravações).
- **Documentos:** o verificador de links não acha mais o link de `docs/backup-format.md`; sobram os dois caminhos absolutos fora do
  repositório da spec 118 e as menções a arquivos que já saíram, em specs antigas (registro histórico, mantido).
- `public` intocado: 3 contas e 514 lançamentos antes e depois.

**Não verificado:** o horário de virada de mês na Vercel (só o relógio em UTC simulado com `TZ=UTC`); a tela de Gastos às 23h do
último dia do mês (o teste cobre a função, não a página); as fases 3 e 4. **Revisão independente do Codex: não rodada**, porque
a parte sensível (acesso) ficou de fora e o que entrou é pequeno e coberto por teste; ela vale para a fase 3.

Revisão em voltas: (1) releitura do diff contra o pedido e da lista de achados, que derrubou a hipótese de o `tsc` ler as cópias
em `.claude/worktrees` e achou dois falsos "sem uso" do verificador (as rotas `.well-known`); (2) `formatToParts` no lugar do texto
de `en-CA`, para não depender da localidade; (3) rodada completa sem achado novo.

### Decisões 6 e 7 (concessões e leituras), conferidas em 2026-11-18

- **Leituras das concessões por carga de página**, contadas no servidor real (Next, schema `teste`, uma leitura = as consultas de
  `module_grants` e `role_grants`; antes com o `assertModuleAccess` original, depois com a mudança):

  | Tela | Antes | Depois |
  |---|---:|---:|
  | Recebimentos | 3 | 1 |
  | Horas extras | 2 | 1 |
  | Previdência | 2 | 1 |
  | Gastos familiares | 2 | 1 |

- **Consultas das funções** (roteiro fora da renderização, banco local do dono): Previdência 12 → 10; Recebimentos 16 → 15 (a leitura
  de `overtime_days` saiu; as repetidas de concessões só somem dentro de um pedido de tela, o que a tabela acima mede).
- **Mesmos resultados:** com os dados do dono (banco local, só leitura), as horas para pagamento (9 meses) saem idênticas às da tela de
  Horas extras, e a Previdência (33 períodos, 2 anos) dá o mesmo resumo de cada ano, só sem o `netCents` que sobrava.
- **Testes novos:** `tests/integration/area-access.test.ts` (4: usuário e recusa, uma área não abre outra, **concessão revogada vale na
  chamada seguinte**, usuários isolados), um em `overtime.test.ts` (horas para pagamento iguais às da tela, sem ler os dias,
  isoladas por usuário) e uma asserção em `income.test.ts` (a Previdência não recebe o líquido). Prova por mutação: com um cache
  global de concessões o teste de revogação falha; com o `netCents` de volta o de Previdência falha.
- **Final:** `pnpm check` verde; 349 unitários; 104 de integração no schema `teste` (área, Recebimentos, Horas extras, Gastos,
  documentos, holerite e os seis de MCP); `pnpm build` passa numa pasta à parte (apagada). e2e (Chrome desktop, servidor
  `recebimentos-teste`): com uma conta descartável e as três concessões, 25 passaram e 15 foram pulados; os 2 que falharam
  (`area-navigation`, modal Ajustes da Visão geral) precisam de carteira, que a conta não tinha, e passam com a conta de testes que
  tem a carteira, sem concessões, onde passaram 12 (entre eles os quatro "sem a concessão, … não responde por URL nem por API",
  que provam que o acesso continua negado). A conta descartável foi apagada; `public` ficou com 3 contas, 514 lançamentos e 3
  concessões.
- **Não verificado:** o ganho em tempo na Vercel (só a contagem de leituras); nenhuma medição de produção foi feita.

