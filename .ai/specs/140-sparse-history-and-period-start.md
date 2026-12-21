# 140 — Visão geral: histórico com meses faltando e início do período por conta

Estado: plano **aprovado em 2026-12-15** (Q1: sem limite; Q2: em `target_plans`); implementado, conferido e **no ar desde
2026-12-15** (deploy `<id-do-deploy>`, commit `529bb99`); início gravado no plano do usuário (ver "Na publicação").
Origem: pedido do usuário em 2026-12-15. Na carteira da irmã dele (conta
`ana@exemplo.com`, importada de planilha com competências esparsas), a Visão geral mostra
"Histórico insuficiente" na Variação de 12 meses e no Rendimento de 12 meses e de "Tudo".

## Problema (fatos observados)

A carteira da Ana tem 22 competências entre jun/2023 e dez/2026, com buracos (ex.: out/2025 →
fev/2026 → jul/2026). Três regras do app, pensadas para a carteira do usuário (quase contínua), esvaziam
os cards:

1. **Variação, comparação exata por calendário** ([spec 030](030-overview-calendar-comparisons.md),
   `get-overview-data.ts`): "12 meses" exige a competência de exatamente 12 meses antes (dez/26 → dez/25);
   "Mês" exige a do mês anterior. Sem ela, "Histórico insuficiente: sem Dez/25".
2. **Rendimento, só entre meses consecutivos** ([spec 126](126-overview-returns.md),
   `monthReturns` e `periodReturn` em `domain/projection.ts`): o rendimento de um mês só existe se o mês
   anterior existe, e o acumulado é nulo se faltar qualquer mês no caminho. Com buracos, "12 meses" e
   "Tudo" ficam vazios; só "Mês" aparece.
3. **Início do período fixo para todas as contas** (`PERIOD_START = 2023-10-01`, decisão do usuário de
   2026-10-02 para a carteira dele, spec 030): vale para qualquer conta. Na Ana, jun–set/2023 ficam
   fora de "Tudo", do gráfico de rendimento e da Projeção.

Sobre o rendimento dos meses importados de planilha (sem movimentações): `buildMonthFlows` conta posição
que aparece como aporte e posição que some como retirada, mas o crescimento de uma posição que continua
(inclusive por aporte feito nela) é lido como rendimento. Isso é o limite já registrado na spec 126 e
**não muda** aqui; a tela passa só a dizer quando o número é aproximado.

## Decisões propostas

### D1 — Início do período por conta

- O início de "Tudo" (Variação, Rendimento, gráfico de rendimento) e do histórico da Projeção passa a ser,
  por padrão, **a primeira competência da conta**.
- A conta pode fixar outro mês: campo opcional `period_start` (date, dia 1) em `target_plans`, o plano
  único por usuário (spec 054), que já guarda os ajustes da Visão geral (a tolerância). Editado no modal
  **Ajustes** da Visão geral, com o `YearMonthPicker` limitado às competências existentes, e "Primeira
  competência" como opção para limpar.
- `PERIOD_START` sai do código. A carteira do usuário mantém out/2023: depois do deploy, o agente grava
  `period_start = 2023-10-01` no plano dele (passo registrado em Produção), conferindo antes e depois que
  os cards dele não mudaram.
- Backup: campo opcional novo em `targetPlans`, sem mudar a versão (como `assetType`, spec 068); arquivo
  sem o campo restaura com o início na primeira competência. MCP: `visao_geral_investimentos` passa a
  devolver o início usado.

### D2 — Variação com mês faltando: a competência anterior mais próxima

- "Mês" e "12 meses" comparam com a competência pedida; **se ela não existir, com a competência mais
  recente antes dela**. O detalhe diz o mês usado e o que faltou: "desde Out/25 · sem Dez/25" (12 meses)
  e "desde Out/25 · sem Jan/26" (mês). O percentual é o da diferença real entre os dois totais.
- Sem nenhuma competência antes do mês pedido (ou antes do início do período), continua "Histórico
  insuficiente" ou "Primeira competência do histórico", como hoje.
- Com a competência exata existente, **nada muda** (carteira do usuário igual).

### D3 — Rendimento atravessando meses faltando, marcado como aproximado

- `monthReturns` passa a calcular também entre competências **não consecutivas**: um item que cobre o
  salto (de `fromMonth` até `month`), pelo mesmo Dietz modificado, com `spanMonths > 1`.
- `periodReturn(from, to)`: se `from` não é competência, começa na competência mais recente antes dele
  (igual a D2); encadeia os itens até `to`. Deixa de ser nulo por buraco; devolve `approximate: true` e
  quantos meses faltaram quando algum item cobre mais de um mês.
- Card: o valor aparece com o detalhe "aproximado · N meses sem competência". Gráfico de rendimento: o
  item do salto é uma barra no mês em que termina, com a dica "Out/25 → Fev/26 (4 meses)", visualmente
  distinta (padrão da paleta acessível para estimado, conforme o guia de estilos).
- **Projeção não muda de regra**: o retorno anual histórico continua usando só pares de meses
  consecutivos, porque um salto de vários meses não é um retorno mensal. Como `buildBaseline` chama
  `monthReturns`, ele passa a filtrar `spanMonths === 1` explicitamente (com teste). Muda só o início do
  período (D1).

### Efeito na carteira do usuário

Conferido na produção em 2026-12-15 (só leitura): 43 competências de jun/2023 a dez/2026, **sem nenhum
buraco**. D2 e D3 não alteram nada nela; só D1 a afetaria, e o `period_start = 2023-10-01` gravado no
plano dela mantém tudo como está.

## Fora do escopo

- Preencher meses faltando com dados estimados (seriam números inventados apresentados como reais).
- Separar aporte de rendimento nos meses importados sem movimentações (limite da spec 126).
- Comparação com CDI, IPCA ou índices.

## Plano

1. Domínio (TDD, `tests/unit/projection.test.ts` e um teste novo do overview): `monthReturns` com saltos,
   `periodReturn` com início ajustado e `approximate`, escolha da competência de comparação (D2).
2. Migração `target_plans.period_start` (nullable), backup (`TABLE_SPECS`, docs/backup-format.md), leitura
   do início em `get-overview-data.ts` e `get-projection-baseline.ts`; remover `PERIOD_START`.
3. Tela: textos dos cards (`overview-kpis.tsx`), barra de salto no `returns-chart.tsx`, campo no modal
   Ajustes; MCP (`investment-views.ts`) com mês de comparação, início e `approximate`.
4. Ajustar `tests/e2e/overview-adjustments.spec.ts` (hoje fixa "O período começa em Out/23").
5. `pnpm check`, unitários, integração no schema `teste`, navegador (larga e 375 px) com a conta do usuário
   e uma cópia da carteira da Ana restaurada no schema de teste (backup em
   `.private/helper/<conta-da-familia>/importacao/`), revisor independente.
6. Depois do deploy: gravar `period_start = 2023-10-01` no plano do usuário e conferir.

## Critérios de aceite

- Carteira do usuário, antes e depois (com o `period_start` gravado): os mesmos números em Variação e
  Rendimento (Mês, 12 meses, Tudo), no gráfico e na Projeção, em pelo menos 3 competências.
- Carteira da Ana, dez/26: Variação 12 meses "desde Out/25 · sem Dez/25"; Rendimento 12 meses e Tudo
  com valor e "aproximado"; "Tudo" começando em Jun/23.
- Mês com a competência anterior existente: textos e números iguais aos de hoje.
- Backup sem `period_start` restaura e usa a primeira competência; com o campo, faz ida e volta.
- Sem competência antes do mês pedido: continua "Histórico insuficiente".

## Decisões do usuário (2026-12-15)

- Q1: sem limite para a "competência anterior mais próxima", já que o detalhe diz o mês usado.
- Q2: o início do período fica em `target_plans.period_start`.

## Achado durante a implementação: grupo de metas de classe sem meta

No navegador, com a carteira da Ana (sem renda fixa), o modal Ajustes recusava salvar qualquer coisa: o editor
mostra sempre a matriz "Renda fixa: subclasse × resgate", que ficava a 0% e "não somava 100%". Defeito anterior a esta
spec, que impediria usar o campo novo nessa conta. Correção (mesma regra na tela e no servidor,
`isGroupComplete` em `presentation/target-groups.ts`): um grupo que detalha uma classe (renda fixa, renda variável, moeda
dentro da classe) vale vazio quando a meta da própria classe é 0% ou não existe; o selo mostra "Classe sem meta".
Parcialmente preenchido continua recusado.

## Verificação (2026-12-15)

- `pnpm check`; 464 testes unitários (461 + 3 do rendimento com saltos, da competência de comparação e da regra dos
  grupos; nenhum falhou); integração no schema `teste` (`investments-review`, `month-lock-order`,
  `ticker-position-save`: 14 de 14).
- Carteira do usuário (banco local, 43 competências sem buraco), com `period_start = 2023-10-01` gravado no plano local:
  os números de Variação e Rendimento (Mês, 12 meses, Tudo) e a quantidade de barras em mar/24, jul/25, nov/26 e dez/26
  **iguais** aos do código anterior (`dev`). Sem o campo gravado, só "Tudo" muda (começa em Jun/23), como esperado.
- Carteira da Ana (cópia da produção restaurada no schema `teste`), dez/26: Variação 12 meses "−R$ 30.084,88 desde
  Out/25 · sem Dez/25"; Rendimento 12 meses "desde Out/25 · aproximado, 7 meses sem competência"; Tudo "desde Jun/23";
  gráfico com as barras tracejadas e a dica "Mar/24 → Jun/24 (3 meses)". Ajustes: gravou Nov/23 (cards passaram a
  "desde Nov/23") e voltou a "Primeira competência" (campo nulo no banco).
- Navegador interno, larga e 375 px: textos quebram sem rolagem horizontal.
- e2e `overview-adjustments` (desktop-chrome, contra o worktree no banco local): 8 passaram, 1 pulado, 1 falhou por
  dados (a meta "IPCA · Curto" local é 15%, o teste espera 10%), falha já registrada na spec 117.
- Sem revisão independente.
- Limite que continua (spec 126): nos meses importados sem movimentações, compra num ativo que já existia conta como
  rendimento (ex.: na Ana, Mar/24 → Jun/24 +51%, pela compra de bitcoin).

## Na publicação

1. Snapshot do Neon antes não é necessário: a migração só cria uma coluna nula.
2. Depois do deploy, gravar `period_start = '2023-10-01'` no plano ativo de `voce@exemplo.com` e conferir os cards
   dele (Tudo "desde Out/23"). A conta da Ana fica com o campo nulo (primeira competência). **Feito em 2026-12-15**,
   conferido com o código do app na produção (registro em [Produção](../context/production.md)).
