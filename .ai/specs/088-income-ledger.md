# 088 — Recebimentos: entradas, saídas e holerites do mês

Estado: implementada e conferida localmente em 2026-10-07; publicação junto com
as specs 089 a 092.
Origem: pedido do usuário em 2026-10-07, com a tabela de entradas e saídas do
Excel, o gráfico "Balanço Mensal" e o holerite de setembro/26 como exemplo.

## Decisões

- **Área por concessão**, como Gastos familiares (spec 081): módulo `INCOME`
  em Finanças, só para `voce@exemplo.com` (gravado pela migração
  `20261008090100_income_tables` ou por `pnpm auth:access grant <e-mail>
  recebimentos`). Página `/recebimentos`; sem a concessão, 404 nas páginas e
  rotas.
- **Um registro por mês** (`income_months`, único por usuário e mês), com os
  valores da tabela do Excel: salário líquido + extras (um campo só), VA/VR,
  cartão, PIX e VA/VR gasto. Campo vazio é "não lançado" (nulo), diferente de
  zero; um mês só com holerite fica fora do gráfico e mostra "—" na tabela.
  Entradas, saídas e balanço são derivados e nunca guardados. Desde a
  [spec 099](099-negative-expense-values.md), as três saídas podem ser negativas.
- **Holerites dentro do mês** (decisão do usuário: o holerite é lançado no mês
  de Recebimentos e a Previdência só lê). Cada linha (`income_payslips`) tem:
  - nome por tipo, com opções padrão (Salário, Férias, 13º salário, PLR e
    Outro, este com nome livre), pedido do usuário em 2026-10-07;
  - empresa (sugerida pela última usada), início e fim dentro do mês do
    registro, salário bruto (total de vencimentos) e "proporcional"
    ("Necessário calcular" da planilha), marcado sozinho quando o período não
    cobre o mês inteiro e editável;
  - troca de emprego no mês = duas linhas (como março e maio de 2025).
- **Renda da linha:** proporcional = bruto × dias ÷ 30 (mês comercial da
  planilha), arredondada por linha; senão, o bruto inteiro. 13º salário e PLR
  aparecem, mas ficam fora da renda tributável (tributação exclusiva).
- **Tela:** badges de ano (`?ano=`), cards Entradas, Saídas, Poupado e Salário
  bruto, gráfico Gastos × Poupado (barras agrupadas) e a tabela mês a mês
  (Entradas, Saídas, Balanço e Bruto, com totais) no computador a partir de
  `xl`; abaixo disso, um bloco por mês. `?mes=AAAA-MM` abre o mês (links da
  Previdência). Diálogo único para incluir e editar; excluir tem Desfazer.
- **Cores:** seguem o [guia de estilos](../../docs/style-guide.md) da
  [spec 090](090-shared-visual-language.md): valores com `primary`/atenção e
  zero neutro; o gráfico mantém a paleta acessível da spec 038.
- Dinheiro e competência ficam em `src/lib/money.ts` e
  `src/lib/competence.ts`, agora comuns a Gastos familiares e Recebimentos.

## Conferência local (2026-10-07)

Dados da planilha carregados na conta local (spec 092). Em 2026: Entradas
R$ 79.307,33, Saídas R$ 30.409,19 e Poupado R$ 48.898,14, iguais aos totais do
Excel, com o balanço de cada mês igual ao gráfico (Jan +4.487,17 … Ago
+3.962,76; Set +957,00, só com VA/VR).

## Ponto aberto

- **Resolvido em 2026-10-08** (decisão do usuário, [spec 094](094-income-hours-model.md)):
  nada de contar as férias duas vezes. O arquivo de carga novo divide o
  holerite de setembro em salário (R$ 11.705,12) e férias (R$ 1.730,77), que
  somam os R$ 13.435,89; o banco só muda quando o arquivo é importado. O texto
  abaixo é o registro da dúvida original.
- O holerite de setembro/26 mostra que os R$ 13.435,89 de vencimentos já
  incluem as férias (Férias no Mês R$ 1.288,06 + 1/3 R$ 432,69 + Média
  R$ 11,51 = R$ 1.730,77). O usuário manteve as duas linhas (férias e
  salário); somadas, as férias contam duas vezes na renda de setembro
  (Bruto R$ 15.166,66) e o limite de 12% de 2026 sobe R$ 207,70. Se ele
  confirmar a duplicidade, basta remover a linha de férias no mês.
- Anexar o PDF do holerite ao mês fica para depois (sem definição técnica).

## Verificação

- `tests/unit/income.test.ts`: totais de 2026 do Excel, renda proporcional
  (R$ 190,38, R$ 5.887,00, R$ 1.827,00, R$ 6.090,00), 13º/PLR fora da base e
  regras do período.
- `tests/integration/income.test.ts` (schema `recebimentos_teste`): concessão,
  escopo por usuário, pedido repetido, mês único, troca dos holerites,
  período fora do mês, exclusão com Desfazer e CHECKs do banco.
- `tests/e2e/income.spec.ts`: sem a concessão, 404 e sem menu; com ela
  (servidor `recebimentos-teste` do `.claude/launch.json`), cards, gráfico,
  tabela e nenhum transbordo em 320, 375 e 430 px.
- Conferência no navegador (servidor de teste, usuário de teste): inclusão de
  um mês, exclusão e Desfazer, link da Previdência abrindo março/2025.

## Revisão visual (2026-10-08, sem commit)

Pedido do usuário depois de usar a área: cores "muito padrão", tabela "morta",
paddings ruins, o amarelo/laranja não convenceu e o salário bruto deveria ir
para as Entradas.

- **Paleta:** menta (a cor da marca) para o que entra e sobra e violeta para o
  que sai, no lugar do laranja; tokens `chart-saved` e `chart-spent` só de
  Recebimentos. A escolha veio da simulação de daltonismo registrada no
  [guia de estilos](../../docs/style-guide.md) (menta × violeta fica entre 41 e
  49 nos três tipos; menta × laranja cai a 16-18).
- **Cartões:** o `KpiCard` do app ([spec 090](090-shared-visual-language.md)):
  ícone à direita, detalhe (média por mês, taxa de poupança, número de
  holerites) e violeta só nas Saídas; o Poupado leva a barra da taxa.
- **Gráfico:** barras com degradê, grade tracejada, legenda simples (amostra
  quadrada, como nos gráficos de Investimentos) e tooltip com entradas,
  gastos, poupado e taxa de poupança.
- **Tabela** (a partir de 1420 px; abaixo, blocos por mês): colunas por grupo,
  com o **Bruto dentro de Entradas**, em cinza e marcado "ref.", fora do total
  (o Total de Entradas continua sendo líquido + extras + VA/VR, como no Excel):
  - Entradas: Bruto · Líquido + extras · VA/VR · Total;
  - Saídas: Cartão · PIX · VA/VR · Total;
  - Resumo: Balanço, com a **taxa de poupança** (balanço ÷ entradas) em %
    e barra;
  - cabeçalhos de grupo com faixa colorida, colunas de total com fundo
    discreto, linhas de 44 px, ponto no mês atual e rodapé com **Total** e
    **Média** de cada coluna (média só dos meses com valor naquela coluna).
- **Blocos por mês** (abaixo de 1420 px): tira de cor, chip do saldo, entradas,
  saídas e bruto com marca do tom e a barra da taxa.
- Sem mudança de cálculo, modelo, backup ou dados; `savingsRatePercent` e as
  somas e médias do rodapé são funções puras com teste.
- Verificado no navegador (servidor de teste) em 320, 375, 430, 1024, 1280,
  1380, 1420 e 1440 px, sem rolagem lateral da página nem valores cortados.
