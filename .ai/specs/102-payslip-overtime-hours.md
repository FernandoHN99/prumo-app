# 102 — Horas extras pagas pelo holerite lido

Estado: implementada e conferida localmente em 2026-11-03, sem commit nem publicação.
Fatia 4 do plano em [Leitura de documentos com IA e ajustes de Recebimentos](../context/document-ai-plan.md);
usa a leitura da [spec 101](101-payslip-pdf-reading.md).
Origem: pedido do usuário em 2026-11-03: ao anexar o holerite, as horas pagas devem ser
preenchidas sozinhas nas Horas extras.

**Revisada pela [spec 105](105-receipt-with-paid-hours.md) (2026-11-04):** a sugestão (`allocatePayslipHours`),
as regras e a gravação continuam, mas a tela mudou: o diálogo "Horas do holerite", o botão nas Horas extras, o
repasse por `sessionStorage` e a ação `savePayslipHoursAction` saíram. A distribuição agora é a aba **Horas
extras pagas** do formulário do Novo recebimento, gravada junto do dinheiro. A regra "só meses
anteriores ao do holerite" passou a "até o mês do recebimento" na gravação (a sugestão segue usando os
anteriores). As seções "Fluxo" e "Verificação" abaixo descrevem o desenho anterior.

## O problema que a tela resolve

O holerite diz quantas horas extras pagou em cada adicional, mas **não diz de que mês de
trabalho são**. No Dev, o holerite de outubro (14 h a 75% e 69 h a 50%) estava todo atribuído
a setembro, que declarou 14 h. A distribuição por mês é uma decisão do usuário; o app só sugere.

## Fluxo

1. **Ler o holerite** pela aba Horas extras ("Ler holerite (PDF)") ou, depois de salvar o mês
   em Recebimentos com um holerite lido, aceitando "Registrar agora" na pergunta que aparece
   (o holerite lido passa de uma tela à outra pelo `sessionStorage` do navegador, é consumido
   uma vez e não vai ao servidor de novo).
2. O diálogo **Horas do holerite de {mês}** mostra o que o holerite pagou por adicional e uma
   tabela de meses de trabalho (anteriores ao holerite, com horas em aberto ou já sugeridas), com
   as horas a 50%, 75% e 100% de cada mês preenchidas pela sugestão e editáveis. A linha
   "Distribuído" compara, por adicional, o que foi distribuído com o que o holerite pagou.
3. Distribuir **mais** que o holerite pagou é recusado; distribuir **menos** só avisa que o
   resto fica sem mês e não será registrado. Se o holerite já tinha horas registradas, o diálogo
   diz quantas, e gravar **substitui**. Linhas de adicional que o código não soube definir (nem
   pelo valor nem pelo nome) ficam fora, com aviso.
4. "Registrar pagamento" grava; os cards, o gráfico e a tabela da aba mostram o pagamento.

## A sugestão (`allocatePayslipHours`, `domain/payslip-hours.ts`)

Só meses de trabalho **anteriores** ao do holerite. Ordem: o mês anterior (o esperado) e depois
os mais antigos. Passos: (0) um adicional que paga **exatamente** as horas em aberto do mês
esperado vai para ele (o caso do 75% de outubro, que são as 14 h de setembro); (1) cada adicional
nos meses que a regra esperava naquele adicional; (2) o que sobrar, em qualquer mês com horas em
aberto, no adicional que o holerite pagou. O que não cabe fica sem mês. As horas em aberto de um
mês descontam o que **outros** holerites já pagaram.

## Gravação (`savePayslipHours`, `application/payslip-hours.ts`)

- Uma transação: para cada mês distribuído, cria ou atualiza o `overtime_payments` daquele par
  (mês de trabalho, holerite); o que o mesmo holerite pagava em outros meses e saiu da
  distribuição é removido; pagamentos de **outros** holerites não são tocados. Ler e gravar o mesmo
  holerite de novo não duplica. Exige mês de trabalho declarado e anterior ao do holerite.
- **Transcrição das horas** (spec 094): se o mês do holerite já está em Recebimentos, grava ou
  atualiza em `income_hour_records` as horas normais (Salário Base ÷ horas) e as extras por adicional,
  com o valor da linha sem o DSR; isso dá a hora normal exata (R$ 55,52 em outubro/26), que a
  conciliação usa no lugar da estimativa pelo bruto. Sem o mês em Recebimentos, só os pagamentos
  entram, e a mensagem não finge o contrário.
- Valores e DSR continuam **derivados** (nunca guardados), como na spec 098.
- Ação `savePayslipHoursAction` (`actions/overtime.ts`), com a sessão e a concessão `INCOME`.

## Fora do escopo

Comparar o DSR impresso no holerite com o calculado pelo app (o plano previa; o DSR lido aparece só
na prévia, sem comparação), e conciliar as horas de meses não declarados.

## Verificação

- `tests/unit/payslip-hours.test.ts` (9): a sugestão (mês anterior, o caso de outubro/26, o que
  outros holerites já pagaram, adicional diferente do esperado, só meses anteriores, conservação
  das horas), as horas esperadas por adicional pela regra, o agrupamento do holerite e a transcrição.
- `tests/integration/payslip-hours.test.ts` (schema `recebimentos_teste`, 4): gravar por mês, a
  transcrição só com o mês em Recebimentos, substituir a distribuição do mesmo holerite sem tocar
  nos outros, recusas (mês não declarado, igual ou depois do holerite, duplicados, fora dos
  limites) sem gravar nada, e escopo por usuário.
- `tests/e2e/payslip-pdf.spec.ts` (servidor `holerite-ia-teste` com o `gemini-falso`, Chrome):
  distribuir, recusar excesso, o aviso de horas sem mês, gravar, ler de novo e substituir, e o
  repasse de Recebimentos para Horas extras; os dois desfazem o que gravam.
- No navegador: o diálogo no computador e no celular (375 px), com o mês curto no celular.
