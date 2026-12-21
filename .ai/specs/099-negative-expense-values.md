# 099 — Saídas negativas em Recebimentos

Estado: implementada e conferida localmente em 2026-11-03, sem commit nem
publicação. A migração foi aplicada no banco local e no schema de teste
`recebimentos_teste`; na produção ela entra pelo build do deploy.
Origem: pedido do usuário em 2026-11-03: "o mês seguinte eu acabo ficando com
uma saída negativa, de menos 300 reais, porque as pessoas me pagaram em atraso",
e a resposta dele no mesmo dia: só nas três saídas. Faz parte do plano em
[Leitura de documentos com IA e ajustes de Recebimentos](../context/document-ai-plan.md)
(fatia 1).

## Decisões

- **Só Cartão, PIX e VA/VR gasto** podem ser negativos. Salário líquido + extras
  e VA/VR recebido continuam sem negativo (decisão do usuário).
- Um valor negativo é um estorno ou um reembolso que chega depois do gasto: ele
  reduz as saídas do mês e aumenta o balanço. Os totais, o balanço e o rodapé da
  tabela já são somas e subtrações; nada mudou no cálculo. O gráfico Gastos ×
  Poupado já tinha a linha do zero e mostra a barra do gasto abaixo dela.
- **Taxa de poupança acima de 100%** é possível quando as saídas do mês ficam
  negativas (R$ 870 de entrada e R$ 304,94 de saídas negativas dão 135%). É
  consequência direta do balanço ÷ entradas, e não foi alterada.
- **Campo do formulário:** as três saídas ganham um botão ± dentro do campo, que
  põe ou tira o sinal de menos. O teclado decimal do celular (iPhone) não tem a
  tecla de menos, então só digitar não basta; o teclado numérico continua. No
  computador, digitar `-300` também vale. Sair do campo formata como `-300,00`
  (o hífen e o "−" são aceitos). As entradas não têm o botão e recusam o sinal,
  com o campo destacado.
- `parseAmountInput` não mudou (Gastos familiares também o usa e recusa o sinal);
  o novo `parseSignedAmountInput` (`src/lib/money.ts`) aceita o menos antes do
  número, trata "-0" como zero e recusa "+5", "--5", "5-" e "-".

## Mudanças

- **Migração `20261103120000_income_negative_spend`:** troca o CHECK
  `income_months_values_not_negative` pelo `income_months_inputs_not_negative`,
  que vale só para `net_income` e `meal_voucher`. Não altera dados.
- **Ação** `saveIncomeMonthAction` (`src/app/actions/income.ts`): `optionalSpend`
  nas três saídas, com o módulo do valor limitado a R$ 8.699.999,99.
- **Backup de Recebimentos:** as três colunas aceitam valor negativo na
  conferência (`income-backup.ts`). **Sem mudança de versão** (continua em 4):
  não há campo novo, e todo arquivo antigo (sem negativos) segue válido. Um app
  anterior a esta spec recusaria, com mensagem clara, um arquivo que tenha saída
  negativa. Entradas negativas continuam recusadas no arquivo.
- **Formulário do mês** (`src/modules/income/ui/month-dialog.tsx`): `signed` por
  campo e o botão do sinal no `MoneyInput`.

## Verificação

- `tests/unit/income.test.ts` (11 testes): o parser com sinal e seus casos de
  borda, e a saída negativa reduzindo as saídas, subindo o balanço e a taxa, com
  total e média da coluna do rodapé.
- `tests/integration/income.test.ts` (schema `recebimentos_teste`, 13 testes): o
  banco recusa entrada negativa e aceita saída negativa; ledger, totais e backup
  em ida e volta exata com valores negativos; o arquivo continua recusando
  entrada negativa.
- `tests/e2e/income.spec.ts` (servidor `recebimentos-teste`): os 12 cenários
  anteriores aprovados em Chrome e Android (3 pulados, que são do amigo sem a
  área) e o novo aprovado em Chrome, Android e iPhone/WebKit. O novo confere: o botão do sinal
  existe só nas saídas, formata, a prévia mostra −R$ 261,00 e o balanço certo, e
  a entrada negativa é recusada com o campo destacado. Sem gravar.
- No navegador (schema de teste, usuário de teste): mês de novembro com PIX
  −300,00 e Cartão −50,50 salvo e reaberto com os valores e o botão marcado; a
  tabela mostrou −50,50, −300,00, −350,50 e +1.174,94; os cartões e o gráfico
  acompanharam; no celular (375 px) sem rolagem lateral e com o botão dentro do
  campo. O mês de teste foi excluído depois.
- `pnpm check` e os 116 testes unitários aprovados.

## Fora de escopo

Rótulo "estorno" na tabela, negativo nas entradas, e o tratamento de rendas fora
da empresa, que é a fatia 2 do plano (Outras entradas).
