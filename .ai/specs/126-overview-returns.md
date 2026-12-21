# 126 — Visão geral: rendimento da carteira

Estado: plano **aprovado em 2026-12-07** e no ar desde
2026-12-07 (ver "Verificação").
Origem: pedido do usuário em 2026-12-07: a Visão geral mostra só a variação do
patrimônio, que inclui os aportes; falta ver quanto a carteira rendeu.

## O que a tela faz

- Topo com três cards: **Patrimônio total**, **Variação** e **Rendimento**.
- Variação e Rendimento têm, cada um, a escolha **Mês | 12 meses | Tudo** no
  próprio card (por clique, que também serve no celular). Os três cards de
  variação atuais viram um.
- Rendimento: percentual em destaque e o ganho em reais abaixo, descontados os
  aportes e as retiradas.
- No painel de evolução, a escolha **Patrimônio | Rendimento**. Em Rendimento:
  barras do rendimento de cada mês (%) e linha do acumulado no período, com a
  paleta acessível dos gráficos e os mesmos recortes (6M, 12M, ano, tudo).

## Cálculo

O mesmo da [Projeção](124-wealth-projection.md) (`buildMonthFlows`, Dietz
modificado, dividendo em dinheiro incluído), encadeado até a competência
selecionada. Aqui o mês aberto entra, porque os preços dele são atualizados. Mês
faltando no meio do período: o card diz "Histórico insuficiente".

**Limite:** quantidade alterada sem movimentação lançada é lida como rendimento.
Antes de dar por pronto, conferir alguns meses com os dados de produção (MCP, só
leitura) e mostrar ao usuário os que parecerem estranhos.

## Fora do escopo

Rendimento por ativo ou classe e comparação com CDI, IPCA ou índices.

## Plano

1. Rendimento mensal e acumulado no domínio, com testes (TDD).
2. Dados em `get-overview-data.ts`.
3. Cards e gráfico; ajuste dos testes que leem `month-change`, `year-change` e
   `period-change`.
4. Tela da Projeção (revisão da spec 124).
5. `pnpm check`, testes, navegador (larga e celular), revisor independente.

## Verificação (2026-12-07)

- Testes unitários do rendimento (`tests/unit/projection.test.ts`) e do contrato do
  MCP, que passou a levar `returns` e `periodReturns`.
- Navegador interno, tela larga e 375 px: cards, seletor e gráfico, sem rolagem
  horizontal.
- Produção (MCP, só leitura), com o mesmo código do domínio: set/26 +3,24%, out/26
  −0,43%, nov/26 −10,56%, dez/26 (aberto) −5,28%. As quedas de nov e dez são
  explicadas pela posição em bitcoin; nenhum mês pareceu erro de lançamento.
- `tests/e2e/overview-adjustments.spec.ts` foi atualizado para o card único, mas o
  Playwright não foi executado.
