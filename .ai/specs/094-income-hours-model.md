# 094 — Horas do mês em Recebimentos (modelo e arquivo de carga)

Estado: implementada e conferida localmente em 2026-10-08, sem commit nem
publicação. Nenhuma tela mostra as horas (pedido do usuário); o dado só existe
no banco e no backup.

Atualização (spec 098, 2026-10-08/09): as horas declaradas e trabalhadas saíram
da linha do holerite (são do mês de trabalho, outra competência). As horas
extras declaradas e pagas vivem agora nas Horas extras
([spec 098](098-overtime-control.md)), com o pagamento registrado por mês de
trabalho; esta tabela continua sem tela, como a transcrição dos holerites de
2026, e dá a base do valor da hora normal.

Origem: pedido do usuário em 2026-10-08, com os 11 PDFs dos holerites de 2026
(Acme, jan a set): analisar todos, gerar o arquivo de carga completo para o
banco local e, depois, a produção, e modelar as horas, porque "declaro umas
horas e recebo mais ou menos".

## Decisões do usuário (2026-10-08)

- **Granularidade:** total do mês por tipo de hora, não por dia. O controle
  diário pode entrar depois como tabela nova, sem mexer nesta.
- **Escopo do holerite:** só as horas e o valor pago de cada uma. DSR, IR, INSS,
  FGTS e o demonstrativo completo ficam fora do modelo por enquanto.
- **13º de junho:** o adiantamento (R$ 4.822,28, pago em 30/06) entra como
  linha "13º salário" de junho.
- **Correções do arquivo (mesmo dia, depois da primeira entrega):** (1) o líquido
  de julho passa a ser o do holerite, R$ 7.922,79, no lugar dos R$ 7.922,70 da
  planilha; (2) setembro não duplica as férias; (3) as horas normais de março a
  maio ficam em 200 h sem nota de inferência, porque as normais são só as horas
  que não são extras e pesam pouco no cálculo.

## Modelo

Tabela `income_hour_records` (`IncomeHourRecord`, migração
`20261008150000_income_hour_records`), uma linha por mês e tipo
(`@@unique([incomeMonthId, kind])`), com as chaves compostas com o usuário das
outras tabelas da área e exclusão em cascata com o mês:

| Campo | Significado |
|---|---|
| `kind` (`HourKind`) | `NORMAL`, `OVERTIME_50`, `OVERTIME_75` ou `OVERTIME_100` |
| `declaredHours` | horas que o usuário declarou à empresa |
| `paidHours` | horas da linha do holerite (a referência dela) |
| `workedHours` | horas que o usuário realmente trabalhou, pelo controle dele |
| `paidAmount` | valor em reais da linha do holerite, sem o DSR |
| `note` | observação livre (de onde veio a hora, o que foi inferido) |

Horas são `Decimal(7,2)`; valor, `Decimal(12,2)`. Todos os quatro são opcionais:
nulo é "não informado", diferente de zero (como nos valores do mês). O banco
garante horas entre 0 e 744 (um mês de 31 dias) e valor não negativo (CHECKs na
migração, o Prisma não os declara). O desvio declarado × pago × trabalhado é
derivado quando a tela existir; nada é guardado.

- **Escopo por usuário:** `IncomeHourRecord` entra em `OWNED_MODELS`
  (`src/lib/user-db.ts`). Sem isso, as leituras pelo cliente com escopo não
  filtrariam por usuário.
- **Excluir o mês e desfazer** (`income-editing.ts`): as horas saem em cascata,
  então o retrato do desfazer passou a guardá-las e a gravá-las de volta. Salvar
  o mês troca só os holerites; as horas ficam.
- **Sem escrita pela interface:** não há tela, ação nem rota que grave horas.
  Hoje elas entram pelo backup (ou direto no banco).

## Backup de Recebimentos, versão 2

(A [spec 095](095-payslip-taxable-flag.md) levou o formato à versão 3, com
`taxable` nos holerites; o arquivo desta spec foi atualizado para ela e a
versão 2 continua aceita.)

- `INCOME_BACKUP_VERSION` passou a 2, com a tabela `incomeHourRecords`
  (rótulo "Horas") depois de `incomePayslips`; a ordem de gravação respeita a
  referência ao mês e a de apagar é a inversa.
- Arquivos da versão 1 (spec 092) continuam aceitos: a tabela ausente vale como
  vazia, então eles entram sem conversão e a restauração apaga as horas do
  usuário (a restauração sempre substitui a área inteira).
- Conferência estrita das linhas: campo desconhecido (inclusive `userId`), tipo
  fora da lista, horas fora de 0 a 744, valor negativo, mês inexistente e dois
  registros do mesmo tipo no mesmo mês recusam o arquivo antes de gravar.
- O diálogo de importar mostra a linha "Horas" na tabela de contagens (hoje →
  arquivo), por vir de `INCOME_BACKUP_TABLES`. Fora isso, nada na interface mudou.
- Histórico em [docs/backup-format.md](../../docs/backup-format.md).

## Análise dos holerites de 2026

Valores lidos dos PDFs e conferidos: cada total de vencimentos é a soma das
linhas, e o do banco (`income_payslips.gross_salary`) já era igual em todos os
meses. A soma das horas e dos extras abaixo fecha, centavo a centavo, o total
de vencimentos de cada mês.

| Holerite | Pago em | Vencimentos | Descontos | Líquido |
|---|---|---:|---:|---:|
| jan/26 | n/d | 9.135,00 | 2.375,20 | 6.759,80 |
| fev/26 | n/d | 9.653,26 | 2.478,90 | 7.174,36 |
| mar/26 | n/d | 10.259,53 | 2.654,00 | 7.605,53 |
| abr/26 | n/d | 9.378,90 | 2.411,83 | 6.967,07 |
| mai/26 | n/d | 10.091,23 | 2.607,72 | 7.483,51 |
| jun/26, 1ª parcela do 13º | 30/06 | 4.822,28 | 0,00 | 4.822,28 |
| jun/26 | 01/07 | 13.740,10 | 3.611,16 | 10.128,94 |
| jul/26 | 03/08 | 10.697,12 | 2.774,33 | 7.922,79 |
| ago/26 | 01/09 | 12.079,31 | 3.154,45 | 8.924,87 |
| férias de set/26 | 03/09 | 1.730,77 | 154,72 | 1.596,16 |
| set/26 | 01/10 | 13.435,89 | 4.684,72 | 8.751,17 |

Horas pagas (`paidHours` / `paidAmount`), as 18 linhas do arquivo:

| Mês | Normais | Extras 50% | Extras 75% | Extras 100% | DSR (fora do modelo) |
|---|---|---|---|---|---:|
| jan | 200 / 9.135,00 | | | | |
| fev | 200 / 9.378,90 | | | | |
| mar | 200 / 9.378,90 | | 9 / 848,95 | | 163,26 |
| abr | 200 / 9.378,90 | | | | |
| mai | 200 / 9.378,90 | | 7 / 660,30 | | 158,47 |
| jun | 200 / 9.378,90 | 49 / 3.446,75 | | 2 / 215,61 | 835,48 |
| jul | 200 / 9.660,48 | 12 / 999,36 | | | 192,18 |
| ago | 200 / 9.660,48 | 8 / 666,24 | | 15 / 1.449,07 | 448,43 |
| set | 173,33 / 8.372,25 | | 18 / 1.521,53 | 13 / 1.255,86 | 638,48 |

Observações da leitura (fatos, sem decisão):

- **Valor da hora:** salário ÷ 200 (R$ 53,90 até junho; R$ 55,52 desde julho,
  quando o salário passou de R$ 9.378,90 para R$ 9.660,48), com o adicional
  de 50%, 75% ou 100% por cima. O DSR das extras é uma linha à parte.
- **Mar, abr e mai:** o holerite (layout antigo) traz "30 Dias" no lugar de
  horas; as normais ficam em 200 h (jan e fev trazem 200:00 hs, e de junho em
  diante o layout novo traz 200). Sem nota: as horas normais são as que não
  são extras e pesam pouco no cálculo.
- **Fev:** a "Diferença de Salário" (R$ 243,90, ev. 17) é o retroativo de
  janeiro, e o "Reembolso de Desconto Indevido" (R$ 35,00, ev. 104) devolve a
  taxa assistencial de janeiro. Ficam fora das horas; a linha de horas normais
  de fevereiro leva só os R$ 9.378,90.
- **Set:** as horas normais são 173,33 porque os 4 dias de férias saem delas
  (26 dias × 200 ÷ 30). O holerite de setembro (R$ 13.435,89) já contém as
  férias (R$ 1.730,77) e desconta o líquido delas (R$ 1.596,16, pago em 03/09).
  Para não contar duas vezes (decisão do usuário, ponto aberto da
  [spec 088](088-income-ledger.md)), o arquivo divide o mês: **Salário
  R$ 11.705,12** (base 173,33 h + DSR + extras de 75% e 100%) e **Férias
  R$ 1.730,77** (08/09 a 13/09), que somam o total do holerite. A renda
  tributável de 2026 da Previdência cai R$ 1.730,77 em relação à planilha da
  spec 092 (o limite de 12% cai R$ 207,70).
- **Líquido × planilha** (`netIncome`, "líquido + extras"): iguais em jan, fev,
  abr, mai e ago; **jul foi corrigido para R$ 7.922,79** (a planilha tinha
  R$ 7.922,70, e as entradas de 2026 passam de R$ 79.307,33 para R$ 79.307,42);
  mar tem R$ 406,29 a mais que o holerite; jun, R$ 17.833,00 (holerite mais o
  adiantamento do 13º dá R$ 14.951,22); set não está lançado. Mar e jun ficam
  como estão: a planilha pode ter extras que o holerite não mostra.
- Declaradas e trabalhadas ficam `null` em todas as linhas: os PDFs só trazem o
  que foi pago. O usuário preenche depois, no arquivo ou, quando houver tela,
  nela.

## Arquivo de carga

`backups/recebimentos/recebimentos-holerites-2026-10-08.backup.json` (fora do
Git), versão 2, ids estáveis (UUID v5 das linhas novas): parte do estado local
exportado em 2026-10-08 (`estado-local-antes-das-horas-2026-10-08.json`, igual
ao export das 02:53 UTC) e acrescenta:

- 1 holerite: 13º salário de 01/06 a 30/06, R$ 4.822,28, não proporcional (fora
  da renda tributável da Previdência; o Salário bruto de junho em Recebimentos
  passa de R$ 13.740,10 para R$ 18.562,38);
- 18 linhas de horas (tabela acima);
- as correções acima: líquido de julho em R$ 7.922,79 e setembro dividido em
  salário e férias.

Totais: 21 meses, 25 holerites, 18 linhas de horas. Em 2026, as entradas passam
a R$ 79.307,42 e o poupado a R$ 48.898,23 (julho, +R$ 0,10); as saídas não mudam.
O bruto de setembro é R$ 13.435,89, igual ao holerite.

## Como importar

A restauração substitui os recebimentos do usuário inteiros, então o arquivo é
completo (não se importa o da spec 092 antes dele).

1. Local: `pnpm db:migrate`, `pnpm db:generate` e reiniciar o `pnpm dev`; depois
   Recebimentos → Backup → Importar backup, ou
   `pnpm income:backup restore --user voce@exemplo.com <arquivo>` (simula) e
   `--apply`.
2. Produção: depois do deploy com a migração, Recebimentos → Backup → Importar
   backup com o mesmo arquivo. Deploy não restaura backup
   ([Produção](../context/production.md)).

## Fora de escopo

Tela, formulário ou rota de horas; comparação declarado × pago × trabalhado;
controle diário; DSR, férias, descontos e demais eventos do holerite;
anexar o PDF ao mês.

## Verificação

- `tests/integration/income.test.ts` (schema `recebimentos_teste`, 11 testes):
  uma linha por tipo; limites do banco (negativo, mais de 744 h, valor
  negativo, mês de outro usuário); salvar o mês mantém as horas; excluir leva as
  horas e o desfazer as devolve iguais; ida e volta exata do backup v2;
  conferência estrita; versão 1 aceita e versão 3 recusada; isolamento por
  usuário na exportação; carga do arquivo (21 meses, 25 holerites, 18 linhas,
  totais de 2026 com o ajuste de julho, renda tributável R$ 1.730,77 menor,
  líquido de julho, bruto de setembro igual ao do holerite e soma de agosto
  fechando o total de vencimentos).
- `prisma migrate diff` do schema contra as migrações: sem diferença.
- `tsc --noEmit`, `eslint` e os 89 testes de `tests/unit`: sem erros.
