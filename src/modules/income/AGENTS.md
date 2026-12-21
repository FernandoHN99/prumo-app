# Renda (módulo `income`)

Área pessoal sob Finanças, chamada "Recebimentos" até a [spec 129](../../../.ai/specs/129-navigation-cash-flow-and-overtime.md)
(chaves, URLs `/recebimentos`, concessão `INCOME` e backup mantêm o nome antigo), com duas telas: Entradas e saídas (entradas, saídas e
holerites, lançados pelo botão **Lançar mês**, [spec 107](../../../.ai/specs/107-launch-month-flow.md); specs [088](../../../.ai/specs/088-income-ledger.md),
[092](../../../.ai/specs/092-income-backup-and-load.md),
[094](../../../.ai/specs/094-income-hours-model.md) e
[095](../../../.ai/specs/095-payslip-taxable-flag.md)) e as Horas extras
([spec 098](../../../.ai/specs/098-overtime-control.md)). A Previdência
([spec 089](../../../.ai/specs/089-pension-pgbl-limit.md)) lê os holerites daqui.
No menu, Gastos familiares aparece dentro de Renda, mas é outro módulo, com concessão e dados próprios.

- Toda leitura e gravação passa por `getIncomeDb`/`getIncomeContext`
  (`application/income-db.ts`), que confere a concessão `INCOME`. As tabelas
  `income_*` e `overtime_*` estão em `OWNED_MODELS` (`src/lib/user-db.ts`).
- **Lançar mês** (spec 107, antes "Novo recebimento"): o mês não tem líquido nem VA/VR próprios. As entradas
  são o **líquido de cada holerite** (`income_payslips.net_salary`, zero ou mais, ao lado do bruto) e as
  **entradas com tipo** (`income_entries`, onde o VA/VR é o tipo `MEAL_VOUCHER`). No formulário elas formam uma
  lista única (`ui/income-lines.ts`, `ui/income-lines-section.tsx`): o tipo escolhido decide se a linha é
  holerite (empresa, período, líquido, bruto) ou entrada simples (só o valor). O seletor só oferece Salário,
  Férias, 13º, PLR, VA/VR e Outra entrada (com nome livre): não reponha Reembolso, Venda, Presente, FGTS nem
  Outro holerite (decisão do usuário), mas o banco e o backup aceitam os tipos antigos e a linha gravada com um
  deles o mostra no seletor (`lineTypeOptions`). As saídas (Cartão, PIX, VA/VR
  gasto) seguem campos do mês. Escolher no formulário novo um mês já lançado abre o lançamento dele
  (`onRetarget`); com algo digitado, pede confirmação. As colunas `income_months.net_income` e `meal_voucher`
  ficam no banco **sem uso**: não leia nem grave (uma spec futura as remove). Mudar a regra de conversão do
  legado exige mudar a migração, `domain/income-legacy.ts` e os testes juntos.
- Dinheiro em centavos e horas em centésimos inteiros fora do banco (9 h = 900,
  `domain/overtime.ts`); o banco guarda `Decimal`.
- **Um lugar só para lançar** (spec 129): o formulário do mês (`ui/month-dialog.tsx`, aberto por
  `ui/use-month-dialog.tsx` nas duas telas) tem as abas Lançamento, **Horas lançadas** (mês de trabalho = mês do
  formulário; `ui/overtime-declaration.tsx`, com a folha `.xlsx`) e **Horas extras pagas** (holerite do mês).
  Só as horas podem ser salvas antes de o holerite chegar, sem criar `income_months`. Horas lançadas ficam em
  `overtime_months` e são gravadas antes do recebimento; os pagamentos ficam em `overtime_payments` (um por
  holerite), gravados na mesma transação do dinheiro por `applyPayslipHours`. Excluir o mês de dinheiro exclui
  as horas que ele pagou; as horas lançadas se excluem na aba delas.
- A tela Horas extras só acompanha (a linha abre o formulário; as regras ficam em Ajustes): não ponha nela campo
  nem botão de lançamento, PDF ou um quadro de holerites. Avisos: o único é o de **horas pagas sem mês de
  trabalho** (`unassignedPayslipHours`, derivado de `income_hour_records` menos os pagamentos), aprovado na spec
  129; os avisos de "conferir" continuam fora. Não registre pagamento de um mês sem horas lançadas. A
  conciliação (`reconcileOvertime`) é derivada e nunca guardada; nenhum mês fica "não pago" antes do prazo do
  holerite seguinte.
- Saídas do mês (Cartão, PIX, VA/VR gasto) podem ser negativas (spec 099: estorno
  ou reembolso), e as entradas não. Um campo que aceita sinal usa
  `parseSignedAmountInput` e o botão ± do `MoneyInput` (o teclado decimal do
  celular não tem o menos); `parseAmountInput` continua recusando o sinal.
- Entradas fora do holerite (spec 100, `income_entries`; o VA/VR desde a 107): renda fora do holerite (VA/VR,
  FGTS, reembolso, venda...), sempre positiva. Soma nas Entradas e fica fora do bruto, da
  Previdência e das horas extras; não use um holerite "Outro" para isso. A lista
  do mês só é trocada quando `entries` vem em `IncomeMonthInput`.
- Leitura do holerite em PDF ([spec 101](../../../.ai/specs/101-payslip-pdf-reading.md)): a IA só
  transcreve (`domain/payslip-document.ts`); tudo que decide, confere e classifica é código, e a prévia só
  preenche o formulário do mês, que o usuário revisa e salva. `payslip-merge.ts` fica sem zod porque
  roda no navegador. Não grave nada a partir da leitura sem a ação do usuário, e não mande ao provedor
  nada além do texto sem dados pessoais (`redactPayslipText`).
- Horas pagas pelo holerite ([spec 102](../../../.ai/specs/102-payslip-overtime-hours.md), tela revista na
  [105](../../../.ai/specs/105-receipt-with-paid-hours.md)): o holerite não diz de que mês de trabalho são as
  horas; o app só sugere (`allocatePayslipHours`) e o usuário decide na aba do recebimento. A gravação
  (`applyPayslipHours`) substitui a distribuição do mesmo holerite e nunca toca nos de outros.
- PDFs anexados ([spec 103](../../../.ai/specs/103-income-document-attachments.md)): o arquivo fica no
  armazenamento privado e só sai por `GET /api/recebimentos/documentos/{id}`; nunca exponha o endereço
  do armazenamento. O backup leva só os dados dos anexos.
- `income_hour_records` (spec 094) é a transcrição das linhas de horas dos holerites: dá a base do valor da hora
  normal e o aviso de horas sem mês; não é fonte das horas pagas (que são `overtime_payments`).
- Holerite linha a linha ([spec 131](../../../.ai/specs/131-payslip-lines.md), `income_statements` e
  `income_statement_lines`): a cópia do que o PDF diz, **só para consulta**; nenhum total, a Previdência ou as horas
  extras o leem. Entra pelo salvar do mês (leitura do PDF) ou pelo MCP, sempre por
  `application/payslip-statements.ts`, que remove CPF, conta, e-mail e telefone; o mesmo holerite (mesmos totais e
  valores) substitui o anterior (`sameStatement`).
- Os totais dos meses importados vêm dos dias; quem muda um dia, a folha ou as
  regras chama `recomputeImportedTotals`.
- A leitura das folhas (`domain/overtime-sheet.ts`) não depende de biblioteca;
  `application/overtime-xlsx.ts` (servidor, `exceljs`) só transforma o arquivo
  em grade. Folhas reais têm anos errados e dias da semana divergentes: a
  leitura corrige pelo dia da semana e avisa, nunca inventa horas.
- Adicionais: os da CLT, regra única desde jan/26 (decisão do usuário); o
  diálogo de Regras guarda versões futuras. A análise das planilhas está em
  [Análise das folhas de horas](../../../.ai/context/overtime-analysis.md).
- Mudança nas tabelas segue [docs/backup-format.md](../../../docs/backup-format.md)
  (`INCOME_BACKUP_VERSION`, hoje 8).
- Testes que gravam rodam no schema `teste`
  (`tests/integration/income.test.ts` e `overtime.test.ts`); o servidor de teste
  é a configuração `recebimentos-teste` do `.claude/launch.json`.
- O MCP (spec 111) também grava aqui, pelas mesmas funções de `income-editing.ts`, `overtime-editing.ts` e
  `payslip-hours.ts` e pelos mesmos esquemas de `application/income-input.ts` e `overtime-input.ts` (as ações só os
  importam). Mudar um esquema, uma regra ou o que a gravação aceita muda também as ferramentas
  `src/modules/mcp/application/write-tools-income.ts`; o MCP não anexa nem lê PDF (o Claude transcreve com `salvar_holerite_detalhado` o PDF que o usuário mandar na conversa).
