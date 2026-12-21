# 123 — Previdência: renda tributável pelo mês em que é recebida

Estado: **implementada e commitada na `dev`** (`9b2b9da`, 2026-12-07), no ar desde 2026-12-07. Plano aprovado pelo usuário no mesmo dia. A regra das férias mudou em relação à proposta inicial, por pesquisa (ver "Regra aprovada"). Verificada com unitários, integração, `pnpm check`, e2e e navegador interno em desktop; revisão com Codex em duas rodadas, com os achados corrigidos. Pendente: conferência no celular e com os números reais da produção.
Origem: pedido do usuário em 2026-12-07. Ele recebe o holerite de um mês no mês
seguinte (o de dezembro entra em janeiro), então a renda tributável do ano é a
recebida no ano, e não a dos meses trabalhados. Substitui a regra de ano-base
da [spec 089](089-pension-pgbl-limit.md) na parte da renda tributável.

## Fatos observados

Lidos pelo MCP `portfolio` (dados de produção, somente leitura) em 2026-12-07:

- Um registro de Recebimentos (`income_months.month`) é o **mês trabalhado**: os
  holerites dele têm início e fim dentro do mês. Ex.: o registro 2025-12 traz o
  holerite de 01/12 a 31/12/2025.
- A Previdência soma a renda tributável pelo ano do **início** do holerite
  (`periodYear`, spec 089), como o "Ano Base" da planilha.
- Os registros vão de jan/2025 a nov/2026 (23 meses). Não há dez/2024.
- Há uma única férias tributável: 08 a 13/09/2026, R$ 1.730,77, no registro de
  set/26. Em 2025, as férias de maio estão marcadas como não tributáveis.

Impacto com os dados atuais (salários tributáveis; 13º e PLR ficam fora):

- dez/25 (R$ 9.135,00) sai de 2025 e entra em 2026: **2026 ganha R$ 9.135,00
  de renda**, ou R$ 1.096,20 de limite (12%).
- 2025 perde os mesmos R$ 9.135,00 e fica **sem dez/24**, que não existe no
  app: o total de 2025 fica incompleto até esse holerite ser informado.
- 2026 fecha já: o último holerite da janela, nov/26 (recebido em dez/26), está
  lançado. dez/26 não entra em 2026.
- As férias de set/26 contam em 2026 nas duas regras; não mudam o total.

## Pesquisa sobre férias (2026-12-07)

- **Regime de caixa:** o IRPF considera rendimento do ano em que foi recebido,
  não o ano a que o período se refere. Fontes: [contabeis.com.br, fórum sobre
  IRRF e regime de caixa](https://www.contabeis.com.br/forum/departamento-pessoal-e-rh/163610/duvida-irrf-regime-de-caixa/)
  e [o artigo sobre pagamento de férias](https://www.contabeis.com.br/noticias/73282/pagamento-de-ferias-regras-prazos-e-impactos-tributarios/).
- **Data do pagamento:** férias são tributadas no pagamento, "independentemente
  do período em que serão gozadas", citando o art. 620 do Decreto 9.580/2018
  (fonte: [pesquisa de DP sobre IRRF e férias](https://suporte.starsoft.com.br/portal/pt/kb/articles/confer%C3%AAncia-de-rendimentos-e-irrf-em-f%C3%A9rias)).
- **Prazo de pagamento das férias:** até 2 dias antes do início do gozo (CLT,
  art. 145), com o terço e o abono ([texto do art. 145](https://modeloinicial.com.br/lei/CLT/array-0x55e12e2af2f0/art-145)).
- **Prazo do salário:** até o 5º dia útil do mês seguinte ao vencido (CLT, art.
  459, §1º), ou seja, o mês seguinte ao do registro.
- **Limite do bruto:** a base do 12% é o total de rendimentos tributáveis do
  ajuste; 13º e PLR têm tributação exclusiva e ficam fora (resultado de simulador
  comercial, confirmar na Receita).
- **Ressalva:** não consegui a página oficial da Receita sobre o IRPF. As fontes
  acima são de contabilidade e de DP. Vale conferir as perguntas e respostas da
  Receita do exercício antes de declarar.

## Regra aprovada

1. **Salário e demais linhas tributáveis** (exceto férias): o holerite conta no
   ano do mês seguinte ao do registro (`addCompetenceMonths(registro, 1)`).
2. **Férias:** conta no ano de (início das férias − 2 dias). Premissa: o pagamento
   é no último prazo do art. 145, em dias corridos. A data real do pagamento não
   está no app; se o usuário pagar antes e houver virada de ano, a regra erra
   nesse caso. Um campo de data de pagamento seria uma spec própria.
3. **Só o tributável:** entram as linhas com `taxable`. 13º e PLR ficam fora,
   como hoje. Uma linha não tributável não tem data de recebimento (a regra
   aprovada só a define para as tributáveis): fica no ano do registro e aparece
   na tabela com "—" em vez de uma data presumida (ajuste da revisão do Codex,
   2026-12-07).
4. **Sem dado novo:** nada de campo no banco. Não muda o modelo, o backup
   (`docs/backup-format.md`) nem o MCP.
5. **Aportes não mudam:** continuam no ano em que foram feitos.
6. **Aviso de janela incompleta:** quando não há holerite do registro de dez(Y−1),
   o painel do ano mostra "falta o holerite de dez/AA, recebido em jan/AA", para
   que um total parcial não passe como fechado. Vale para 2025 agora; a
   informação vai depois, por lançamento ou pelo usuário.
7. **Tabela:** coluna "Recebido em" com o mês de pagamento de cada linha. A
   tabela do ano inclui o holerite de dez do ano anterior e as férias pagas no
   fim do ano anterior.
8. **Anos da seleção:** pelo ano de recebimento. Não há alternativa lado a lado
   com a regra antiga: a planilha segue com a regra dela, sem atualização.

## Respostas do usuário (2026-12-07)

- Férias: o usuário pediu a pesquisa; o resultado mudou a regra das férias
  (item 2 acima), que não segue o mês seguinte.
- Dezembro de 2024: sem o valor. Fica vazio; 2025 mostra o aviso (item 6).

## Plano

1. **Domínio** (`src/modules/pension/domain/pension.ts`): `paymentCompetence`
   (salário pelo `PAYMENT_LAG_MONTHS = 1`; férias pelo início − 2 dias), o
   `receiptYear` derivado dele e a checagem de dez(Y−1) em `summarizePensionYear`
   e `pensionYears`.
2. **Tela** (`src/modules/pension/ui/pension-view.tsx`): coluna "Recebido em" na
   tabela e nos cartões de meses; aviso de janela incompleta; texto do card
   "Renda tributável" com a janela (dez(Y−1) a nov(Y)).
3. **Testes unitários** (`tests/unit/pension.test.ts`): salário com a defasagem;
   férias pelo início − 2 dias, incluindo a virada de ano; 2025 e 2026 com os
   novos totais, conferidos por cálculo à parte; 13º e PLR fora; aviso sem dez(Y−1);
   anos da seleção; a barra do limite.
4. **Testes e2e** (`tests/e2e/pension.spec.ts`): ajustes aos novos números e à
   coluna, no servidor de teste, sem tocar nos dados reais.
5. **Documentos:** esta spec; nota de substituição na spec 089; linha no índice
   `.ai/specs/README.md`; seção Previdência de `.ai/context/current-state.md`.
   Os números de conferência da 089 ficam como registro histórico.
6. **Verificação:** `pnpm check`; `pnpm exec tsx --test tests/unit/pension.test.ts`;
   e2e da Previdência no servidor de teste (`E2E_BASE_URL`, schema de teste);
   conferência no navegador em 320 e 1440 px.
7. **Revisão:** voltas do dev e revisor independente (`/codex:review --wait`),
   por ser cálculo tributário.

## Fora do escopo

- Limite de 12%, aportes, PGBL e VGBL, projeção até dezembro e saldo das
  previdências: não mudam.
- Abono pecuniário (venda de férias): não aparece nos dados. Se aparecer, precisa
  de regra própria.
- Data real de pagamento por linha: fica para uma spec própria, se a premissa do
  item 2 não servir.
- A aba Previdência da planilha: não será atualizada.

## Verificação

- `pnpm check` (eslint e tsc): verde após a última alteração de código.
- `pnpm exec tsx --test tests/unit/pension.test.ts`: 13 de 13. Os números de 2025 e de 2026 foram conferidos à mão a partir das linhas do teste, antes de rodar o código.
- `pnpm exec tsx --test tests/integration/income.test.ts` no schema `teste`: 18 de 18. Os dois cenários com os totais antigos agora comparam com um cálculo direto das linhas recebidas no ano.
- e2e `tests/e2e/pension.spec.ts` no servidor de teste (porta 3120, schema `teste`), com o usuário de teste: 4 passaram e "sem a concessão" ficou de fora, porque o usuário já tem a área. A concessão de Previdência e a de Recebimentos foram dadas ao usuário de teste só no schema `teste`; "um mês trabalhado" passou com os holerites semeados.
- Navegador interno, 1440 px, depois do ajuste do 13º: 2026 com R$ 135.400,55 e 13 holerites; 2025 com R$ 9.135,00, o aviso de dez/24 e o 13º com "—" na coluna "Recebido em".
- Chrome com o Claude, antes do ajuste do 13º: confirmou os dois anos e o aviso. Desde então, a conferência passou a ser feita no navegador interno.
- Codex (somente leitura), duas rodadas. A primeira achou dois pontos importantes e um nit: testes de integração com os totais antigos, 13º com data presumida e uma frase do README. A segunda achou um nit: o cartão do celular não mostrava o "—". Todos foram corrigidos.
- Dados semeados para a conferência: holerites de teste no schema `teste`, não na conta real.
- Pendente: conferência no celular, porque o último ajuste de texto não foi visto em tela; e conferência com os números reais da produção, com o usuário.
