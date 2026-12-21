# 124 — Investimentos: aba Projeção do patrimônio

Estado: plano **aprovado em 2026-12-07** e no ar desde
2026-12-07 (ver "Verificação").
Origem: pedido do usuário em 2026-12-07: uma aba de projeção em Investimentos que
mostre o patrimônio futuro, parametrizável (horizonte, salário, gastos, aporte,
retorno), com cenários e uma meta ("quando chego a R$ 1 milhão?").

## Decisões do usuário (2026-12-07)

- Retorno anual inicial: **histórico da carteira**, editável.
- Aporte mensal base: **o balanço médio de Recebimentos** (entradas menos saídas do
  mês), porque o usuário investe tudo o que sobra (decisão de 2026-12-08, no lugar de
  "aportes menos retiradas"). Sem a área ou sem mês completo, vale a média do que
  entrou na carteira, já descontado o que saiu.
- Inflação: campo de IPCA anual e **chave entre valores nominais e de hoje (reais)**.
- Escopo: projeção determinística **mais meta mais cenários** (pessimista, base,
  otimista), sem Monte Carlo nesta fatia.
- Retorno histórico negativo: **a tela começa nele mesmo**, com o aviso no campo,
  sem trocar por um padrão (2026-12-07).

## Fatos observados

- Navegação: telas de uma área ficam em `src/modules/access/domain/areas.ts`
  (`APP_AREAS`, `PageKey`) e o ícone em `area-nav.tsx` (`PAGE_ICONS`).
- Série mensal de patrimônio: `getPortfolioMonths()` (total por competência).
- Recebimentos já guarda holerites (líquido) e, por mês, `cardSpend`, `pixSpend`
  e `mealVoucherSpend`; a área é opcional (`INCOME`).
- Gráficos usam a paleta acessível do [guia de estilos](../../docs/style-guide.md).

## Proposta

Tela `/projecao` (item "Projeção" em Investimentos, sem concessão própria, só
`INVESTMENTS`). Somente leitura: nada grava, sem mudança de modelo de dados.

**Domínio puro** (`modules/portfolio/domain/projection.ts`, testado por TDD):
`project({ startBrl, monthlyContribution, annualReturn, inflation, months,
contributionGrowth })` devolve a série mensal; `monthsToTarget(...)` devolve o
primeiro mês em que o patrimônio atinge a meta (ou "não alcança no horizonte").
Taxa mensal = (1+anual)^(1/12)−1; valor real = nominal / (1+IPCA)^(t/12).

**Retorno histórico** (`buildMonthFlows` e `buildBaseline` no domínio): o fluxo é
das posições de cada competência (posição nova pelo valor de mercado, a removida
pelo valor anterior, nas demais aportes menos retiradas, sem transferências
internas). Retorno mensal por Dietz modificado, com dividendo em dinheiro, em
todos os pares de meses consecutivos desde Out/23 (o mesmo "Tudo" da Visão geral;
pedido do usuário em 2026-12-07, no lugar dos últimos 24), anualizado; o mês
aberto mais recente fica de fora. Aporte = média do balanço
(`monthTotals`) dos 12 últimos meses completos de Recebimentos: anteriores ao mês
corrente de São Paulo, com salário líquido e com gasto de cartão ou Pix lançado;
nunca abaixo de zero. O balanço inclui vale recebido menos vale gasto. A leitura passa por
`getIncomeDb()`, que confere a área `INCOME`. Sem a área ou sem mês completo, o
aporte é a média do fluxo externo dos 12 últimos meses da carteira (o mesmo do
retorno: posição nova conta pelo valor, a removida sai); a tela diz qual das duas
fontes usou. Nessa reserva, quem cadastrar um investimento
que já tinha o verá na média daquele ano (aceito; o slider corrige). Com menos de 6 pares, a tela avisa e começa em 10%.

**Limite:** mudança de quantidade sem movimentação lançada (histórico antigo) é
lida como rendimento.

**Controles** (estado só na página; a URL planejada ficou de fora porque os campos
são texto digitado): horizonte (anos ou data
alvo), aporte mensal, crescimento anual do aporte (modela "salário aumenta X%"),
retorno anual, IPCA, nominal/real, meta em R$.
Simulações "e se": aporte +/− R$ ou % (cobre "diminuir gastos" como sobra
maior) e retorno +/− pontos.

**Saída**: gráfico de linha com três cenários (retorno −2 p.p., base, +2 p.p.,
ajustáveis), cartões (patrimônio no horizonte, total aportado, rendimento
acumulado, data da meta por cenário) e tabela anual. Componentes core
(`KpiCard`, `Segmented`, `premium-panel`), `tailwind-variants`.

## Fora do escopo

Monte Carlo, imposto de renda sobre rendimentos, projeção por classe de ativo,
fase de retirada/aposentadoria, gravar cenários, MCP para a projeção (feito depois, na [spec 127](127-mcp-pension-and-projection.md)).

## Plano

1. Domínio `projection.ts` + testes (TDD): juros compostos, aporte crescente,
   real vs nominal, tempo até a meta, meta já atingida, retorno zero.
2. `get-projection-baseline.ts` (retorno e aporte históricos) + teste com dados
   de fixture.
3. Página `/projecao`, entrada em `areas.ts` e `area-nav.tsx`, controles e URL.
4. Gráfico, cartões e tabela; revisão visual larga e celular.
5. `pnpm check`, teste da área, conferência no navegador com schema de teste;
   atualizar `current-state.md`, `docs/architecture.md` (tabela de áreas) e o
   índice de specs.

## Verificação

- 2026-12-07: `pnpm check` limpo; testes `projection` e `areas` passando (29).
- Segunda volta do revisor: três pontos (média contando cadastro, trava do retorno
  no limite, mês com perda total) corrigidos.
- 2026-12-08, aporte pelo balanço: unitários e `mcp-planning` (schema `teste`)
  passando; tela larga e 375 px; revisor independente sem erro de conta ou de acesso.
  Dele: mês pela metade deixou de contar e a descrição no MCP foi completada.
- Navegador interno em `localhost:3000` (banco local, cópia antiga), tela larga e
  375 px: cartões, gráfico, tabela, nominal/de hoje, entrada inválida, sem erro de
  console e sem rolagem lateral.
- Revisor independente somente leitura (com o escopo por usuário conferido):
  achados no retorno e no aporte corrigidos, salvo o limite acima.
- Não rodados: Playwright e a conferência com os dados de produção.

## Revisão da tela (aprovada e implementada em 2026-12-07)

Origem: o usuário pediu uma tela mais simples, para mexer e ver o resultado.

- Botão **Ajustes** no topo (`AdjustmentsButton`) abre um modal com: reajuste anual
  do aporte, IPCA e variação dos cenários. Tudo começa nos padrões da carteira.
- Na tela, uma escolha **"Quanto vou ter" | "Quando chego"**:
  - "Quanto vou ter": slider de horizonte (1 a 50 anos), sem campo digitado; o
    patrimônio é o resultado.
  - "Quando chego": campo da meta em R$; o prazo é o resultado, e o gráfico e a
    tabela vão até ele.
- Sliders de **aporte mensal** e **retorno anual**, com o valor ao lado, começando
  na média e no histórico; "Voltar ao histórico" restaura.
- Nominais e De hoje (reais) continuam, cada um com o (i) explicando
  (`Segmented` com `info`, como no CLT × PJ).
- Saem os botões de horizonte e os atalhos "E se" (os sliders os substituem).
- Ajuste pedido em 2026-12-07: o valor ao lado de cada slider também se digita
  (`EditableValue`): clicar abre o campo, Enter ou sair confirma, Esc desiste. O
  aporte aceita até R$ 10 milhões e o retorno de −99% a 100%, além da faixa do
  slider, que fica na ponta. A aba continua em Investimentos (usa os dados da
  carteira; Ferramentas guarda o que não lê dados).
- O `StepSlider` das metas é reaproveitado sem mudança: a Projeção converte a faixa
  (mínimo e passo) em posições do deslizante.
- Faixas: horizonte 1 a 50 anos; aporte 0 a 20 mil (ou três vezes a média) de 50 em
  50; retorno −30% a 40% de 0,5 em 0,5, sempre contendo o histórico.
- Pela meta, gráfico e tabela vão até o fim do ano em que o cenário base chega nela
  (50 anos quando não chega).

A nota de rodapé sobre a estimativa (retorno constante, imposto, IPCA e cenários)
saiu da tela a pedido do usuário em 2026-12-07.
