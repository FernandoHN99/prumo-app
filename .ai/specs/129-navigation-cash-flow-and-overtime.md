# 129 — Barra lateral, reorganização de Recebimentos e horas pagas a mais

Estado: partes A, B e C implementadas e verificadas em 2026-12-08 (no ar desde
2026-12-08). B e C aprovadas pelo usuário no mesmo dia.
Origem: pedido do usuário em 2026-12-08.

## A. Abrir e fechar áreas sem navegar (feito)

- A linha de uma área com várias telas só abre ou fecha a lista; não navega.
  Área de uma tela só continua sendo link.
- Sem escolha do usuário, fica aberta só a área atual; o que ele abre ou fecha
  fica no cookie `areas-open`, válido para a barra e a gaveta do celular.

Verificação: `pnpm exec tsc --noEmit`, ESLint, e2e de navegação, Gastos
familiares, áreas, trilha e CLT × PJ em `recebimentos-teste` (desktop e dois
celulares) e capturas da barra aberta, recolhida e da gaveta.

## B. Fluxo de caixa (feito)

Pedido do usuário: um lugar só para lançar o mês (holerite, saídas, horas
lançadas e pagas); Horas extras vira acompanhamento só de leitura, como a
Previdência; sem tela separada de Holerites. Na aprovação: Gastos familiares
fica **fora** do Fluxo de caixa.

- "Recebimentos" virou **Fluxo de caixa**, e a "Visão geral" dela, **Balanço
  mensal**. Chaves, URLs, concessão e formato de backup não mudaram.
- "Lançar mês" tem as abas Lançamento, **Horas lançadas** (mês de trabalho = mês
  do formulário, com a folha `.xlsx`) e Horas extras pagas. Dá para salvar só as
  horas, sem criar o mês de dinheiro.
- Horas extras só acompanha; a linha abre o mesmo formulário. Ajustes continua nela.

## C. Horas pagas a mais visíveis (feito)

Fato lido em produção em 2026-12-08: o holerite de out/26 pagou 83 h extras
(69 a 50% e 14 a 75%); 76 h estão ligadas a meses de trabalho (inclusive 10 h
do próprio out/26, adiantadas) e 7 h a 50% não estão em mês nenhum. Os demais
holerites fecham exatamente.

- A linha do mês indica as horas pagas adiantadas.
- Aviso "N h sem mês de trabalho no holerite de …" com Distribuir, derivado de
  `income_hour_records` menos `overtime_payments`; sem mudar o modelo. Só vale
  para holerites a partir do primeiro mês com horas lançadas. As horas só podem
  ir para um mês de trabalho até o do holerite.

## D. Nomes finais: Renda (feito)

O usuário não gostou de "Fluxo de caixa" nem de "Balanço mensal" e decidiu, em
2026-12-08: a área se chama **Renda**, com as telas **Entradas e saídas**,
**Horas extras** e **Gastos familiares**. Isto substitui os nomes da parte B e a
decisão de manter Gastos familiares fora.

- Só o menu junta as telas. Gastos familiares mantém URL, concessão, dados e
  backup próprios, sem ligação com as saídas.
- Cada tela de Renda exige a própria concessão. Com Renda desligada, Gastos
  familiares aparece sozinho no menu, como link direto.
- Quem não tem Investimentos e tem as duas entra por Entradas e saídas.

Verificação: `tsc`, ESLint e 416 testes de unidade; e2e no `holerite-ia-teste`
(navegação, áreas, Gastos familiares, Renda, Horas extras e backup); menu e
telas a 1440 e 360 px. Não conferido: dois cenários de `family-expenses` que
precisam de lançamentos (a conta de teste não tem nenhum).

## Fora do escopo

Ligar Gastos familiares às saídas; mudar modelo de dados; publicar.

## Verificação (B e C)

`pnpm check`; 411 testes unitários; integração no schema `teste` (income,
income-documents, overtime, mcp-write-income: 43); e2e de navegação, Fluxo de
caixa, Horas extras, backup, Previdência e leitura de holerite (Gemini
simulado), em desktop e dois celulares; capturas em 1440, 360 e 320 px com dados
semeados na conta de teste e removidos depois. Não conferido: dados reais (nada
foi publicado) e o MCP pelo Claude real.
