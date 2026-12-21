# 100 — Outras entradas em Recebimentos

Estado: implementada e conferida localmente em 2026-11-03, sem commit nem
publicação. A migração está no banco local e no schema de teste; na produção
entra pelo build do deploy. Fatia 2 do plano em
[Leitura de documentos com IA e ajustes de Recebimentos](../context/document-ai-plan.md).
Origem: pedido do usuário em 2026-11-03: lançar renda que não vem da empresa
(o FGTS do aniversário) sem que ela vire "salário bruto" nem entre na Previdência.

## Problema observado

O FGTS de novembro/26 estava lançado como holerite "Outro" (não tributável) e
dentro do líquido do mês. O holerite entra na coluna Bruto da tabela, exige empresa
e período, e o líquido é um campo só. Não havia onde registrar uma renda de outra fonte.
O cálculo das horas extras não era afetado (só lê holerites do tipo Salário).

## Decisões

- **Tabela `income_entries`** (outras entradas do mês): tipo (`FGTS_BIRTHDAY`,
  `REIMBURSEMENT`, `SALE`, `GIFT`, `OTHER`), nome livre (obrigatório no tipo
  Outro) e valor **sempre positivo** (CHECK no banco). Saída negativa continua
  sendo das três saídas ([spec 099](099-negative-expense-values.md)).
- **Soma nas Entradas** (`MonthTotals.incomeCents` = líquido + VA/VR + outras) e
  fica fora do Bruto, do Bruto tributável, da Previdência e das horas extras. Um
  mês só com outras entradas conta como lançado. A tabela ganha a coluna
  **Outras** no grupo Entradas, entre o VA/VR e o Total, com total e média no
  rodapé; as listas do celular só mostram o total de Entradas, que já a inclui.
- **Formulário do mês:** abaixo de Líquido + extras e VA/VR, uma lista de
  "Outra entrada" (tipo, valor e, no tipo Outro, o nome), com "Adicionar outra
  entrada" e "Remover". A prévia soma. Sem botão de sinal: negativo é só das saídas.
- **Gravação:** `updateIncomeMonth` troca a lista de entradas inteira quando ela
  vem, e a deixa como está quando ausente (outros chamadores, como a futura
  leitura do holerite, não apagam entradas sem querer). A ordem digitada é
  guardada por um milissegundo a mais em `createdAt`. Excluir o mês leva as
  entradas e o desfazer as devolve.
- **Backup de Recebimentos, versão 5:** nova tabela `incomeEntries`
  (`INCOME_BACKUP_VERSION` 5; as versões 1 a 4 continuam aceitas, com a tabela
  vazia). Conferência estrita: valor positivo, tipo conhecido, nome no tipo Outro
  e mês existente. Restaurar um arquivo de versão anterior substitui as entradas
  atuais por nada, como com qualquer tabela ausente. Detalhes em
  [docs/backup-format.md](../../docs/backup-format.md).

## Migração dos dados do Dev (decisão do usuário, 2026-11-03)

O FGTS de novembro/26 (R$ 3.515,44) foi movido, só no banco local do usuário
(`voce@exemplo.com`): entrou como "FGTS (saque-aniversário)" em Outras
entradas, e o holerite "Outro" e o líquido de novembro saíram. Antes, um backup
do estado foi gravado em `backups/recebimentos/estado-dev-antes-outras-entradas-2026-11-03.json`
(fora do Git). **Na produção isso é manual**, pela tela de Recebimentos: depois do
deploy, abrir o mês, trocar o holerite "Outro" por uma outra entrada e limpar o líquido.

## Verificação

- `tests/unit/income.test.ts` (13): entradas somam nas Entradas, ficam fora do bruto e do tributável, mês só com
  entrada conta como lançado, coluna e total do ano, e as regras do valor e do nome.
- `tests/integration/income.test.ts` e `overtime.test.ts` (schema `recebimentos_teste`, 22): gravar, trocar a
  lista, manter quando ausente, recusar nome vazio e valor zero ou negativo (no
  serviço e no banco), excluir e desfazer, escopo por usuário, backup v5 em ida e volta,
  conferência estrita e a versão 4 sem a tabela.
- `tests/e2e/income.spec.ts` (Chrome, Android e iPhone/WebKit; 23 aprovados, 5 pulados
  por serem do amigo sem a área ou só do computador): cabeçalhos da tabela com
  "Outras" e o formulário com o tipo Outro, as mensagens de erro e a prévia, sem salvar.
- `pnpm check` e os testes unitários aprovados.
