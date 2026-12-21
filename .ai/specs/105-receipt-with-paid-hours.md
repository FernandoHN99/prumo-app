# 105 — Novo recebimento com as horas extras pagas

Estado: implementada e conferida localmente em 2026-11-04 (`dev`), sem commit nem publicação.
Origem: pedido do usuário em 2026-11-04, depois de usar o fluxo das specs 098, 101 e 102: o dinheiro
e as horas extras pagas chegam **juntos**, no mesmo holerite, então se registram juntos; "Horas extras"
é só para declarar. Revisa o fluxo de [098](098-overtime-control.md), [101](101-payslip-pdf-reading.md)
e [102](102-payslip-overtime-hours.md); o plano geral está em
[Leitura de documentos com IA](../context/document-ai-plan.md).

## Decisões do usuário (2026-11-04)

- O botão **Ler holerite (PDF)** sai do cabeçalho de Recebimentos e das Horas extras. Fica só dentro
  do formulário do **Novo recebimento**, em destaque (largo, no topo).
- "Novo mês" passa a **"Novo recebimento"**: dinheiro e pagamento de horas extras acontecem juntos,
  nunca separados.
- O pagamento das horas extras vira uma **aba do formulário do recebimento**; o PDF lido preenche as
  duas partes (o dinheiro e as horas pagas).
- **Horas extras** é só para **declarar**. O anexo da folha `.xlsx` vira um botão **no topo** do
  formulário "Declarar horas": ao anexar, preenche logo abaixo o mês, o período e as horas a mais.
- Continua valendo a trava: **não se registra pagamento de um mês sem declaração de horas extras**.

## Suposições minhas (o usuário mandou perguntar se houvesse dúvida; foram tomadas para seguir)

- A aba de horas pagas é **opcional**: um recebimento sem horas extras (ou quando nenhum mês foi
  declarado) grava só o dinheiro.
- Os pagamentos só se **editam no recebimento**; a tela de Horas extras os mostra para ler.
- Excluir um recebimento **exclui também as horas que ele pagou** (com Desfazer, que as devolve se o
  mês de trabalho ainda existir).
- As horas do PDF só entram na aba se a leitura **acrescentou** linhas ao mês (ler o mesmo PDF de novo
  não duplica nem soma outra vez).
- Um recebimento paga horas de meses de trabalho **até o dele** (o do próprio mês vale, desde que
  declarado); de um mês posterior, nunca.

## Fluxo

### Novo recebimento (`ui/month-dialog.tsx`)

1. No topo, o botão **Ler holerite (PDF)** (`highlightedButtonClass`, de `edit-dialogs.tsx`) e o que a
   leitura trouxe (relatório, anexo "entra ao salvar").
2. Duas abas: **Recebimento** (os campos de sempre) e **Horas extras pagas** (com o total no selo da aba).
3. A aba (`ui/paid-hours-panel.tsx`) lista os meses de trabalho declarados até o mês do recebimento, com
   as horas em aberto de cada um e três campos (50%, 75%, 100%).
   - Sem PDF: mostra o que o recebimento já tinha registrado (ao abrir um existente).
   - Com PDF: a grade vem da sugestão `allocatePayslipHours` (o mês anterior primeiro, depois os mais
     antigos); a linha "Distribuído" compara com o que o holerite pagou. Mais que o holerite pagou é
     recusado; menos só avisa que o resto fica sem mês.
   - Sem nenhum mês declarado: aviso com o link "declare as horas" (`/recebimentos/horas-extras`).
4. **Salvar** grava tudo numa transação: o recebimento, as horas pagas e a transcrição do holerite
   (valor exato da hora, [spec 094](094-income-hours-model.md)). Se as horas forem recusadas (mês não
   declarado, por exemplo), nada é gravado, dinheiro incluído.

### Declarar horas (`ui/overtime-entry-dialog.tsx`, `ui/overtime-entry-parts.tsx`)

Uma tela só, sem etapas nem abas: botão da folha `.xlsx` em destaque no topo → a declaração → os dias
da folha (recolhidos) → ao abrir um mês, os **pagamentos para ler** (resumo e uma linha por holerite, com
o valor e o DSR). Ao anexar num mês novo, a folha escolhe a competência: a que já estava escolhida, se ela
a tem, senão a mais recente ainda não declarada; **Remover** devolve a declaração ao que estava. Nada de
PDF, nada de campos de pagamento. `saveOvertimeEntryAction` não envia `payments`.

### Horas pagas além do declarado (pedido do usuário em 2026-11-04)

O que o holerite pagou **além do que os meses declarados pedem não se perde nem some em silêncio**:

- Ao ler o PDF, as horas que a sugestão não consegue pôr em nenhum mês com horas em aberto ficam no **mês
  esperado** (o anterior ao do recebimento, se declarado; senão o declarado mais recente), e a linha mostra
  o selo **"+N h além do declarado"**. O usuário pode movê-las para outro mês.
- Os meses **já pagos** ficam numa lista à parte ("Meses já pagos"), onde ainda dá para pôr horas; a divisão
  não depende do que foi digitado, para a linha não pular de lugar enquanto se escreve.
- Digitar mais que o declarado também é aceito (não há holerite lido para limitar): vale o mesmo selo.
- Nas **Horas extras**, o mês pago a mais mostra **"+N a mais"** sob as pagas (na tabela, em toda largura), e
  o resumo do formulário diz "Além do declarado". A conciliação já tinha `overpaid`; o mês continua "Pago"
  e a soma das pagas inclui o excesso.
- Sem **nenhum** mês declarado a trava continua (não há onde pôr as horas), mas o holerite lido guarda a
  **transcrição** dele (horas e valores por adicional): o que ele pagou fica no histórico, sem mês. O aviso
  diz isso. Se o usuário tirar horas da tabela, elas ficam sem mês e o aviso lembra que não entram nas
  Horas extras.

## Dados e regras

- **Sem migração e sem mudar o backup**: as horas pagas continuam em `overtime_payments` (versão 6).
- `income-editing.ts`: `IncomeMonthInput.overtime?` (`allocations`, `hourRecords`). Ausente, os pagamentos
  do recebimento ficam como estão; presente, a distribuição troca inteira (`applyPayslipHours`, dentro da
  transação do recebimento). Trocar a **competência** do recebimento leva as horas que ele pagou; se o
  mês de destino já tem horas pagas sem recebimento (dado de antes desta spec), a troca é recusada.
- `applyPayslipHours` (em `application/payslip-hours.ts`) valida: cada mês e cada adicional uma vez,
  horas de 0 a 744, mês de trabalho **declarado** e não posterior ao do recebimento.
- `EntryInput.payments` (Horas extras) ficou opcional: ausente, os pagamentos do mês não são tocados;
  `[]` os apaga (a camada de gravação ainda aceita o fluxo antigo, a interface não o usa).
- Domínio (`domain/payslip-hours.ts`): `paymentCandidates`, `registeredPayments`, `mergeHourRecords`;
  grade pura em `ui/paid-hours.ts`.
- A página de Recebimentos recebe os meses declarados por `getWorkMonthsForPayment`
  (`application/get-overtime-view.ts`).

## Removido

O botão do cabeçalho de Recebimentos e o das Horas extras; o repasse entre telas pelo `sessionStorage` e a
pergunta "Registrar agora"; o diálogo **Horas do holerite** (`payslip-hours-dialog.tsx`); a ação
`savePayslipHoursAction`; as etapas e abas Anexo/Pagamento do formulário de Horas extras.

## Testes

- Unitários: `paymentCandidates`, `registeredPayments`, `mergeHourRecords` (`tests/unit/payslip-hours.test.ts`)
  e a grade, incluindo a sobra no mês esperado e o "além do declarado" (`tests/unit/paid-hours.test.ts`).
- Integração (schema `recebimentos_teste`): `tests/integration/receipt-hours.test.ts` (criar com horas,
  recusar mês não declarado sem criar nada, o próprio mês, editar com e sem `overtime`, trocar a competência,
  excluir e desfazer, declarar sem tocar nos pagamentos, pagar além do declarado e guardar só a transcrição
  sem mês declarado) e `payslip-hours.test.ts` (regra nova).
- E2E (servidor `holerite-ia-teste`, Gemini de mentira): `payslip-pdf.spec.ts` (botão só no Novo recebimento,
  leitura, aba travada, gravar tudo num passo, excluir leva as horas, horas além do declarado nas duas telas,
  anexo guardado), `overtime.spec.ts`
  (declarar com a folha no topo, pagamentos só para ler) e `income.spec.ts` ("Novo recebimento").
- Conferido nas três plataformas (desktop, `mobile-chrome`, `mobile-safari`) e com capturas de tela.

## Pontos abertos

- Publicar: depende do pedido do usuário (a `dev` ainda não foi mesclada na `main`).
- Os valores das horas pagas continuam calculados com a hora normal do holerite; sem transcrição, é uma
  estimativa pelo bruto ([spec 098](098-overtime-control.md)).
