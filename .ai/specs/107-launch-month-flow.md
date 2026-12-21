# 107 — Lançar mês: entradas por holerite e por tipo

Estado: implementada e conferida localmente em 2026-11-05 (`dev`), com revisão independente do Codex (somente leitura); sem
commit nem publicação. As migrações já estão no banco local do usuário; na produção entram pelo build do deploy.
Origem: pedido do usuário em 2026-11-05 (por voz, depois de usar o "Novo recebimento" da
[spec 105](105-receipt-with-paid-hours.md)): o modal grava também as saídas do mês, então "recebimento" é um
nome pequeno demais; o campo fixo "Entradas" (líquido + extras) não faz sentido ao lado dos holerites; o VA/VR
não é holerite; e escolher um mês que já tem cadastro deve trazer os dados dele. Revisa o formulário das specs
[088](088-income-ledger.md), [100](100-income-other-entries.md) e [105](105-receipt-with-paid-hours.md).

## Pedido (os 5 pontos)

1. Um nome melhor para o botão e o modal "Novo recebimento".
2. Sai o campo fixo "Entradas" (salário líquido + extras). As entradas passam a ser **holerite por holerite**,
   cada um com **líquido** e **bruto**; o total de entradas do mês é derivado.
3. O **VA/VR** é outra entrada, não holerite: adiciona-se como uma entrada **escolhendo o tipo**.
4. As **saídas continuam como estão** (Cartão, PIX, VA/VR gasto, com valor negativo da spec 099).
5. Escolher no modal um mês que **já tem cadastro** traz os dados dele preenchidos.

## Decisões do usuário (2026-11-05, rodada única de perguntas)

- **Nome:** o botão passa a **"Lançar mês"**. O título do modal é "Lançar mês" quando o mês é novo e
  **"Lançamento de novembro de 2026"** quando o mês já existe. O menu, a aba, o título da página e o endereço
  continuam **Recebimentos** (`/recebimentos`).
- **Entradas numa lista só, com tipo.** Um botão **"Adicionar entrada"**; o tipo decide os campos:
  - tipos de **holerite** (Salário, Férias, 13º salário, PLR): empresa, período, **líquido**, **bruto**,
    proporcional e tributável;
  - tipos de **entrada simples** (VA/VR e Outra entrada): só o valor (e o nome livre em "Outra entrada").
- **O seletor de tipo oferece só esses seis** (ajuste do usuário em 2026-11-05, antes do commit): Salário, Férias,
  13º salário, PLR, VA/VR e Outra entrada. Reembolso, Venda, Presente, FGTS (saque-aniversário) e Outro holerite
  **saíram da escolha**; o que não é um dos seis entra como "Outra entrada", com o nome que o caracteriza
  (Reembolso, venda do monitor...). Salário não estava na lista dita pelo usuário; ficou, por ser o holerite
  principal (guess meu, a confirmar). O banco, o servidor e o backup **continuam aceitando** os tipos antigos, e um
  lançamento já gravado com um deles abre e salva como está: a linha mostra o tipo antigo no seletor até o
  usuário trocá-lo (`lineTypeOptions`). Nenhum dado foi convertido.
- **Líquido existente:** nos meses com mais de um holerite, o líquido do mês inteiro vai para o holerite de
  **Salário de maior bruto** e os outros ficam com líquido 0. O total do mês não muda; o usuário divide depois,
  se quiser. No seu backup de 03/11 são 6 dos 23 meses (mar, mai, jun e dez/2025; jun e set/2026); nos outros 17
  o líquido vai para o único holerite. O PDF lido com várias linhas (salário + férias) segue a mesma regra.

## Decisões minhas (o usuário pediu para propor; confira)

- **Líquido do holerite:** obrigatório, de 0 a R$ 8.699.999,99 (0 existe para as linhas de um mesmo PDF cujo
  líquido está em outra linha). O bruto continua maior que zero.
- **VA/VR vira o tipo `MEAL_VOUCHER`** das entradas (spec 100). Na tabela, o VA/VR segue em coluna própria
  (soma das entradas desse tipo), "Outras" é o resto das entradas e "Líquido" é a soma dos líquidos dos
  holerites (o cabeçalho "Líquido + extras" vira "Líquido"; as extras já vêm dentro do holerite que as pagou).
- **O mês com holerite conta como lançado** (o líquido é obrigatório); só as saídas, só entradas ou só holerites
  também contam. Um mês com campos todos vazios continua "não lançado".
- **Horas extras pagas:** a aba continua no modal, por mês, como na spec 105 (renomeada "Lançamento" / "Horas
  extras pagas"). O PDF lido passa a preencher o **líquido do holerite** (a linha de Salário de maior bruto) em
  vez de somar num campo do mês; nada muda em `overtime_payments`.
- **Abrir "Lançar mês"** (botão e atalho `n`) continua como antes: no mês atual se ele ainda não está lançado e, se já
  está, sem mês escolhido (o usuário escolhe, e um mês existente abre pré-preenchido). Assim a leitura do PDF de outro
  mês segue funcionando num formulário novo, sem esbarrar num mês aberto.
- **Trocar o mês no modal** (só em mês novo): se o escolhido já existe, o formulário vira o lançamento dele. Se
  o formulário já tem coisas digitadas ou um PDF lido, pede confirmação antes de descartá-las. Em um mês
  existente, o seletor continua mudando a competência dele (spec 105), e escolher outro mês já lançado segue
  recusado ao salvar.
- **PDF de um mês já lançado, num mês novo:** continua recusado, com a mensagem apontando o campo Mês.
- **Expandir e contrair (migração segura):** as colunas `income_months.net_income` e `meal_voucher` **ficam no
  banco, sem uso e sem gravação** nesta entrega, como cópia do que havia antes da conversão; uma spec futura as
  remove depois que a produção confirmar. Elas saem do modelo de uso, do backup e dos testes.

## Dados

- `income_payslips.net_salary` (`netSalary`, `DECIMAL(12,2) NOT NULL`, `CHECK (net_salary >= 0)`).
- Enum `IncomeEntryKind` ganha `MEAL_VOUCHER`.
- `income_months.net_income` e `meal_voucher`: sem uso (veja acima), nulos nos meses novos.
- **Migrações** (duas, porque um valor novo do enum não pode ser usado na transação que o cria):
  1. `income_meal_voucher_kind`: `ALTER TYPE ... ADD VALUE 'MEAL_VOUCHER'`.
  2. `income_net_per_payslip`: acrescenta `net_salary`, converte e fixa o `NOT NULL`:
     - o líquido do mês (nulo vale 0) vai para o holerite de maior prioridade (Salário primeiro, depois maior
       bruto, depois o mais antigo); os outros recebem 0;
     - mês **sem holerite** e com líquido maior que zero: nasce uma entrada `OTHER` chamada "Líquido do mês
       (sem holerite)" com esse valor (nos dados conhecidos não há nenhum; é a rede de segurança);
     - `meal_voucher` maior que zero vira uma entrada `MEAL_VOUCHER` do mês.
     Tudo numa transação, sem apagar nada; o total de Entradas de cada mês é conferido igual antes e depois.
- **Backup de Recebimentos, versão 7:** `incomeMonths` perde `netIncome` e `mealVoucher`; `incomePayslips`
  ganha `netSalary`; `incomeEntries` aceita `MEAL_VOUCHER`. Os arquivos das versões 1 a 6 continuam aceitos e
  são **convertidos pela mesma regra da migração** (o líquido e o VA/VR do mês viram `netSalary` e entrada); a
  prévia avisa da conversão. A conversão é uma função pura do domínio, testada. Detalhes em
  [docs/backup-format.md](../../docs/backup-format.md).
- Totais por mês (`monthTotals`): `netIncomeCents` (soma dos líquidos), `mealVoucherCents`,
  `otherIncomeCents` (entradas que não são VA/VR) e `incomeCents` (os três). Bruto, tributável e Previdência
  não mudam.

## Tela

### Modal (`ui/month-dialog.tsx`)

- Título conforme a decisão acima; as abas viram **Lançamento** e **Horas extras pagas**.
- Mês, **Entradas** (lista única), **Saídas** (três campos, como hoje), prévia (Entradas, Saídas, Balanço, Salário
  bruto, Bruto tributável). Os campos fixos "Salário líquido + extras" e "VA/VR" (entrada) saem.
- Cada cartão da lista tem o seletor de tipo, "Remover" e os campos do tipo. Trocar o tipo entre as duas
  famílias converte o cartão (holerite → entrada: o líquido vira o valor; entrada → holerite: o valor vira o
  líquido e o resto recebe os padrões do mês) sem mudar a posição dele na lista.
- Lógica pura da lista (tipos, o que o seletor oferece, conversão, validação) em `ui/income-lines.ts`, testada.

### Pré-preenchimento

- O `MonthDialog` recebe os meses do ano para saber se o escolhido existe. No mês novo, escolher um mês lançado
  troca o alvo para a edição dele (com a nota "Mês já lançado: aberto com os dados dele."); com o formulário
  sujo, aparece antes a confirmação "Abrir <mês> descarta o que você digitou aqui".

### Leitura do PDF

- `mergePayslipPreview` devolve o líquido do PDF **na linha acrescentada que o leva** (Salário de maior bruto
  entre as acrescentadas) e 0 nas outras; sem líquido no PDF, o campo fica vazio e a nota pede que o usuário o
  digite. A nota "o líquido foi somado ao do mês" some.

## Fora do escopo

- Apagar as colunas antigas (spec futura, depois da produção confirmar).
- Abrir o mês existente a partir da leitura de um PDF num mês novo (hoje recusado, com mensagem).
- Atrelar as horas extras pagas a cada holerite (continuam por mês de recebimento).
- Renomear a área, a aba ou o endereço.

## Plano

1. Spec e índice (este arquivo).
2. Modelo: Prisma (`netSalary`, `MEAL_VOUCHER`), duas migrações, `pnpm db:migrate` e `pnpm db:generate`; conferir a
   conversão num schema com dados antigos (soma de entradas igual antes e depois).
3. Domínio: `Payslip.netCents`, `IncomeValues` só com saídas, `monthTotals`/`summarizeYear`, `payslipProblem`
   (líquido), regra pura de conversão do legado (`domain/income-legacy.ts`).
4. Aplicação: leitura do ledger, gravação (`income-editing`), ação (`actions/income`), backup v7 e conversão,
   `payslip-import`/`payslip-merge`/`payslip-apply`.
5. Tela: `income-lines.ts`, a lista única, pré-preenchimento, nomes; coluna "Líquido" da tabela.
6. Testes: unitários (domínio, lista, fusão, conversão), integração (gravar, backup v7 e conversão da v6, migração),
   e2e de Recebimentos nos três perfis.
7. Docs: `AGENTS.md` de Recebimentos, `docs/backup-format.md`, `current-state.md`, índice das specs.
8. Revisão independente (Codex, somente leitura), por mexer em dinheiro e modelo de dados.

## Verificação

Feita em 2026-11-05, no schema de teste `recebimentos_teste` (nunca nos dados reais) e, para a migração, num schema
descartável com dados antigos inventados.

- **Migração:** aplicada no banco local do usuário (22 meses, 33 holerites): o total de entradas de cada mês ficou igual ao de
  antes (conferido contra o backup exportado antes), e nenhum mês com mais de um holerite ficou com líquido em mais de um.
  Num schema descartável com meses inventados (um holerite; Salário e 13º; sem holerite com líquido e VA/VR; empate de
  bruto; líquido nulo e VA/VR zero; mês vazio) a conversão deu o resultado da regra. O bloco de conferência do próprio SQL
  desfaz a migração se algum total mudar.
- `pnpm check` (lint e tipos) aprovado. Unitários: 196 aprovados, entre eles os novos de `income-legacy`, `income-lines`,
  `income` (totais e líquido) e a fusão do PDF. Integração (`income`, `overtime`, `payslip-hours`, `payslip-import`,
  `receipt-hours`, `income-documents`): todas aprovadas, incluindo o líquido no servidor, o backup v7 em ida e volta, os
  arquivos reais das versões 1, 2 e 6 do usuário entrando com o mesmo total de entradas por mês, e arquivo antigo com tabela
  que não é lista recusado sem apagar nada.
- **E2E de Recebimentos, Horas extras, Previdência e leitura de PDF** (`desktop-chrome`, `mobile-chrome`, `mobile-safari`):
  77 aprovados e 17 pulados (os cenários do amigo sem a área, a tabela larga fora do computador e os que gravam, que só
  rodam no `desktop-chrome`). Cenários novos: nome e título, a lista única com tipo, o seletor só com os seis tipos, VA/VR
  como entrada, troca de tipo, e o pré-preenchimento com a confirmação. Depois do ajuste do seletor (2026-11-05), só o
  `income.spec.ts` foi rodado de novo (35 aprovados e 5 pulados nos três perfis); os de PDF, Horas extras e Previdência não
  usam o seletor e valem da rodada anterior. Capturas de tela conferidas no celular (390 px) e no computador (1280 px).
- **Revisão independente (Codex, somente leitura, cópia isolada só com os arquivos da tarefa):** dois achados, ambos
  procedentes e corrigidos com testes: (alto) a conversão tratava uma tabela do backup que não é lista como lista vazia, o que
  apagaria dados na restauração; (médio) trocar o tipo da linha, editar o valor e voltar trazia o valor antigo. Sem outros
  achados sobre a migração, a regra do legado, os totais, o escopo por usuário e o formulário.

Não verificado: a produção (a migração roda no build do deploy; veja abaixo) e os cenários e2e dos outros módulos, que a
mudança não toca.

## Para publicar (depende do usuário)

1. Exportar o backup de Recebimentos da produção (botão Backup) e confirmar o snapshot do Neon; o app novo restaura o arquivo
   da versão 6 convertendo.
2. O build aplica as duas migrações; conferir no app o total de Entradas de cada mês contra o de antes (a tabela e os cartões).
3. O ledger e o backup não leem mais `net_income` e `meal_voucher`; remover as colunas é uma spec futura.
