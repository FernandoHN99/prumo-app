# 131 — Holerite guardado linha a linha, no app e no MCP

## Estado

Implementada, verificada e no ar desde 2026-12-08. Plano aprovado pelo usuário em 2026-12-08.

## Origem

Pedido do usuário depois da [spec 129](129-navigation-cash-flow-and-overtime.md): guardar o holerite "da mesma forma"
que o lançamento de horas em Excel e incluí-lo no MCP. Até aqui a leitura do PDF guardava o arquivo, o bruto e o líquido
de cada holerite e as linhas de horas; o resto (INSS, IRRF, FGTS, benefícios, descontos) se perdia.

## Decisões

- Duas tabelas ligadas ao mês: `income_statements` (o demonstrativo: empresa, competência impressa, data de pagamento,
  totais, nome do arquivo) e `income_statement_lines` (código, descrição, referência, valor e coluna: provento, desconto
  ou informativo). Um mês pode ter vários (salário, férias, 13º).
- É a transcrição do PDF, só para consulta: não entra no cálculo de entradas, bruto, Previdência ou horas extras, que
  continuam vindo de `income_payslips`.
- No app, a leitura do PDF põe o demonstrativo no formulário do mês e ele é gravado ao salvar. Vale também para um mês
  já lançado (preencher os antigos). A aba Lançamento mostra as linhas e permite excluir o demonstrativo.
- Ler de novo o mesmo holerite substitui o anterior: no mesmo mês, mesmos totais e mesmos valores de proventos e
  descontos.
- Só entram linhas cujo valor está no texto do PDF. CPF, conta, e-mail e telefone são removidos no servidor.
- Backup de Recebimentos na versão 8.
- MCP: as duas tabelas saem por `consultar_tabela`/`agregar_tabela`; `salvar_holerite_detalhado` grava a transcrição num
  mês já lançado (o usuário manda o PDF na conversa) e `apagar_holerite_detalhado` apaga em duas etapas. O arquivo PDF
  continua entrando só pelo app.

## Fora do escopo

Edição das linhas à mão, gráficos ou somas por rubrica nas telas, preenchimento automático dos meses antigos e
publicação.

## Verificação

- `tsc` e `eslint` sem apontamentos; 415 testes de unidade; integração no schema `teste` com 179 de 183. As 4 falhas
  são de `usd-transactions.test.ts` (Investimentos, não alterado aqui; causa não investigada).
- E2E no servidor `holerite-ia-teste` (Gemini de mentira): leitura, gravação, reabertura e remoção do holerite;
  `income` e `overtime` sem falhas. Telas conferidas a 1440 e 360 px.
- Revisão independente sem impedimentos. Corrigidos: substituição só por totais, texto acima do limite do backup depois
  da remoção de identificadores, holerite de outro mês levado junto e descrição vazia.
- Limites: CPF sem pontuação não é removido; nenhum holerite real foi lido (IA simulada) e o MCP não foi testado com o
  Claude real.
