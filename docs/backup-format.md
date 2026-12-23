# Formato do backup em JSON

Fonte principal do formato do arquivo de backup e de como mantê-lo. Desde a
[spec 047](../.ai/specs/047-json-only-data.md), a única forma oficial de
levar dados para dentro ou para fora do aplicativo é este arquivo: exportar e
restaurar pela Configuração (o backup único, [spec 112](../.ai/specs/112-settings-sections-and-unified-backup.md))
ou por `pnpm backup:export --user` e
`pnpm backup:restore --user` ([spec 042](../.ai/specs/042-data-backup.md)). Não
existe mais importação do Excel.

Desde a versão 4 ([spec 052](../.ai/specs/052-per-user-backup.md)), o arquivo é
a carteira de um usuário: os dados dele, sem o usuário, e as cotações
compartilhadas dos símbolos dele ([spec 051](../.ai/specs/051-shared-automatic-quotes.md)).

## Onde está o código

| Arquivo | Papel |
|---|---|
| `src/modules/backup/domain/backup-format.ts` | formato, versão atual (`BACKUP_VERSION`) e ordem das tabelas (`BACKUP_TABLES`) |
| `src/modules/backup/application/backup.ts` | leitura e gravação: `TABLE_SPECS` liga cada tabela ao modelo do Prisma; `UPGRADES` converte arquivos antigos |
| `src/app/api/backup/` | download (`GET`) e restauração em dois passos (`POST`, `check` e `apply`) |
| `src/modules/backup/domain/full-backup-format.ts` | o arquivo completo (envelope), o descritor das áreas e o reconhecimento do arquivo escolhido |
| `src/modules/backup/domain/backup-groups.ts`, `backup-selection.ts` | as partes de uma área (arquivo parcial) e o que está marcado nos diálogos |
| `src/modules/backup/ui/backup-section.tsx` | o backup único da Configuração: exportar com as áreas marcadas e importar com o diálogo por área |
| `src/modules/backup/ui/backup-client.ts`, `backup-summary.ts` | chamadas às rotas de cada área e o resumo "Hoje × No backup" |
| `scripts/backup.ts` | os mesmos passos pelo terminal |

## Nome dos formatos

Os arquivos saem com o prefixo `prumo-` (`prumo-backup`, `prumo-backup-completo`, `prumo-gastos-familiares`,
`prumo-recebimentos`, `prumo-saude`). Até 2026-12-10 o prefixo era `meu-portfolio-`, do nome antigo do app; esses
arquivos continuam sendo aceitos na restauração, lidos como o formato de hoje (`src/modules/backup/domain/format-name.ts`).

## Estrutura do arquivo

```json
{
  "format": "prumo-backup",
  "version": 5,
  "exportedAt": "2026-10-03T18:17:27.609Z",
  "tables": {
    "dataImports": [],
    "institutions": [{ "id": "…", "name": "Inter", "normalizedName": "inter", "createdAt": "…" }],
    "…": []
  }
}
```

- `tables` tem uma lista por tabela, com os campos escalares do modelo do
  Prisma, pelos nomes do Prisma (não os da coluna), menos os de `omit` em
  `TABLE_SPECS`: o `userId` das tabelas da carteira e o `runId` das cotações
  diárias;
- as tabelas da carteira trazem só os dados do usuário que exportou; das
  compartilhadas (`shared` em `BACKUP_TABLES`), `marketQuotes` e `dailyQuotes`,
  só as dos símbolos dos ativos dele, das cotações que ele digitou e do dólar;
- os ids vão como estão, e a restauração os grava de volta, mantendo os
  relacionamentos e os endereços das posições. Um id que outro usuário já usa
  ganha um id novo, e as chaves estrangeiras de `references` acompanham;
- datas vão em ISO 8601 e decimais como texto, que o Prisma aceita de volta;
  BigInt vai como texto e volta pela lista `bigints` da tabela em
  `TABLE_SPECS`;
- a ordem de `BACKUP_TABLES` é a de gravação: cada tabela depois das que ela
  referencia. A limpeza segue a ordem inversa.

Tabelas da versão 5, na ordem: `dataImports`, `institutions`, `accounts`,
`assets`, `portfolioMonths`, `positions`, `positionAllocations`,
`positionTransactions`, `targetPlans`, `allocationTargets`, `manualQuotes` e as compartilhadas
`marketQuotes` e `dailyQuotes`. As execuções da atualização de cotações são de
todos os usuários e não entram no arquivo. O cadastro dos símbolos cotados
(`quote_symbols`, [spec 053](../.ai/specs/053-scheduled-quote-sync.md)) também
fica de fora: ele é derivado dos ativos, e o job agendado cadastra sozinho, na
execução seguinte, os símbolos de um backup restaurado.

Os indexadores compartilhados (`rate_observations`, `rate_coverage`) e a meta
Selic informativa (`reference_rates`, [spec 064](../.ai/specs/064-selic-and-dev-quotes.md),
e o histórico dela, `reference_rate_points`, [spec 067](../.ai/specs/067-selic-per-month.md))
também ficam fora: são dados públicos recarregáveis pelo job, sem vínculos com
uma carteira. Essas tabelas não mudam o conteúdo nem a versão 5 do backup;
exportação, conversão e restauração da carteira permanecem iguais.

As tabelas do MCP (`mcp_clients`, `mcp_connections`, `mcp_authorization_codes`,
[spec 109](../.ai/specs/109-mcp-read-only.md)) são de acesso, como `sessions`:
guardam só o hash dos tokens, ficam fora do backup e não mudam o formato nem a
versão do arquivo. Restaurar um backup não reconecta nem desconecta os assistentes.

A tabela `portfolio_undo_entries` ([spec 117](../.ai/specs/117-investments-review-fixes.md)) guarda por dez minutos a
fotografia do mês antes de cada alteração feita pelas telas, para o botão Desfazer. É dado operacional, como `sessions`:
fica fora do backup, do MCP e da restauração, e não muda o formato nem a versão do arquivo. Restaurar um backup não a
restaura nem a apaga; uma entrada que sobrar apenas vence (e o desfazer recusa, porque a competência mudou).

Desde a [spec 068](../.ai/specs/068-fixed-classification-and-asset-type.md), os
ativos têm `assetType`, opcional: um arquivo sem o campo restaura com o tipo
vazio, deduzido na leitura, sem mudar a versão. Um arquivo com o campo só
restaura num app que já o conhece.

Desde a [spec 140](../.ai/specs/140-sparse-history-and-period-start.md), o plano de metas (`targetPlans`) tem
`periodStart`, opcional: o início de "Tudo" na Visão geral e do histórico da Projeção. Um arquivo sem o campo restaura
com o início na primeira competência, sem mudar a versão.

Desde a [spec 141](../.ai/specs/141-automatic-month-close.md), as competências (`portfolioMonths`) têm `closedAt`,
opcional: a primeira vez que o mês foi fechado. O job só fecha sozinho o rascunho passado sem essa data. Um arquivo sem
o campo restaura com `closedAt` preenchido em todo mês fechado ou anterior ao mês corrente, sem mudar a versão: um
passado em rascunho volta como reaberto à mão. `autoCreatedAt` e `creationNoticeSeenAt` (o aviso da virada
automática) ficam fora do arquivo.

Desde a [spec 079](../.ai/specs/079-auto-income-prefixed-and-movement-filters.md),
os ativos têm `autoIncome` (rendimento automático, padrão falso), e as
classificações (`positionAllocations`), `ratePercent`: a rentabilidade de cada
uma, % do CDI no Pós-fixado e taxa ao ano no Prefixado, opcional. Um arquivo
sem eles restaura com o cálculo desligado e sem taxas, sem mudar a versão. As
posições continuam com os campos do cálculo da spec 060, usados de novo só com
a flag ligada. O `cdiPercent` dos ativos, da spec 060, continua no arquivo, sem
uso.

## Gastos familiares: arquivo próprio

Desde a [spec 084](../.ai/specs/084-family-expenses-backup-and-load.md), os
dados de Gastos familiares (`family_contacts`, `family_series` e
`family_entries`) não entram neste arquivo: têm o próprio, no formato
`prumo-gastos-familiares`, versão 1, com as tabelas `familyContacts`,
`familySeries` e `familyEntries`, sem `userId`. O código fica em
`src/modules/family-expenses/domain/family-backup-format.ts` e
`application/family-backup.ts`; as portas são o backup único da Configuração,
`/api/gastos-familiares/backup` e `pnpm family:backup`.

- restaurar a carteira (este arquivo, versão 5) apaga e regrava só as tabelas
  de `BACKUP_TABLES`: backups antigos, sem a área, não tocam nos gastos;
- restaurar os gastos substitui só os gastos do usuário, com a mesma
  conferência estrita (campo ou tabela desconhecidos, valores fora das regras
  e referências quebradas recusam o arquivo) e ids trocados quando outro
  usuário já os usa;
- as áreas ligadas e os papéis (`module_grants`, `role_grants`) não entram em
  nenhum dos dois arquivos: o usuário liga as áreas na Configuração ([spec 121](../.ai/specs/121-optional-areas.md)), e o
  suporte pode usar `pnpm auth:access`; a marca de mudança (`user_change_marks`, [spec 122](../.ai/specs/122-live-refresh.md)) também fica de fora;
- uma mudança nas tabelas da área segue o roteiro abaixo, com
  `FAMILY_BACKUP_VERSION` no lugar de `BACKUP_VERSION`.

## Recebimentos: arquivo próprio

Desde a [spec 092](../.ai/specs/092-income-backup-and-load.md), os meses e os
holerites de Recebimentos (`income_months` e `income_payslips`) também têm o
próprio arquivo, no formato `prumo-recebimentos`, com as tabelas
`incomeMonths` e `incomePayslips` (versão 1) e, desde a
[spec 094](../.ai/specs/094-income-hours-model.md), `incomeHourRecords`
(versão 2), sem `userId`. A versão 3 ([spec 095](../.ai/specs/095-payslip-taxable-flag.md))
acrescenta `taxable` aos holerites, e a versão 4
([spec 098](../.ai/specs/098-overtime-control.md)) as horas extras a versão 5
([spec 100](../.ai/specs/100-income-other-entries.md)) as outras entradas do mês e a versão 6
([spec 103](../.ai/specs/103-income-document-attachments.md)) os dados dos PDFs anexados. A versão 7
([spec 107](../.ai/specs/107-launch-month-flow.md)) leva o líquido para cada holerite e o VA/VR para as entradas. A versão 8
([spec 131](../.ai/specs/131-payslip-lines.md)) leva os holerites transcritos linha a linha. O código fica em
`src/modules/income/domain/income-backup-format.ts` e
`application/income-backup.ts`; as portas são o backup único da Configuração,
`/api/recebimentos/backup` e `pnpm income:backup`.

- restaurar a carteira ou Gastos familiares não toca nos recebimentos, e
  restaurar os recebimentos não toca nas outras áreas;
- a conferência é estrita como a de Gastos familiares e recusa também mês
  repetido, holerite com período fora do mês, dois meses de horas extras na
  mesma competência, período da folha fora do mês, dia fora do período, dois
  pagamentos do mesmo holerite para o mesmo mês e duas regras a partir do mesmo
  mês;
- a Previdência só lê a carteira e os holerites: não tem arquivo próprio;
- uma mudança nas tabelas da área segue o roteiro abaixo, com
  `INCOME_BACKUP_VERSION` no lugar de `BACKUP_VERSION`.

Versões do arquivo de Recebimentos (a restauração aceita as listadas em
`INCOME_BACKUP_ACCEPTED_VERSIONS`; só pode faltar a tabela que a versão do arquivo ainda
não tinha, por `INCOME_BACKUP_TABLE_SINCE`, e ela vale como vazia):

| Versão | Desde | Mudança |
|---|---|---|
| 1 | 2026-10-07, spec 092 | `incomeMonths` e `incomePayslips` |
| 2 | 2026-10-08, spec 094 | entra `incomeHourRecords` (horas declaradas, pagas e trabalhadas por tipo e mês); o arquivo da versão 1 entra sem conversão, com as horas vazias |
| 3 | 2026-10-08, spec 095 | `incomePayslips` ganha `taxable` (obrigatório: a linha entra na renda tributável do limite do PGBL); os arquivos das versões 1 e 2 entram com `taxable` pelo tipo (13º e PLR fora, o resto dentro), a regra de antes |
| 4 | 2026-10-08, spec 098 | horas extras: entram `overtimeRules`, `overtimeMonths`, `overtimeDays` e `overtimePayments` (vazias na conversão); `incomeHourRecords` perde `declaredHours` e `workedHours`, que saem da linha das versões 2 e 3 quando vazias (com valor, o arquivo é recusado, para não perder dado sem aviso) |
| 5 | 2026-11-03, spec 100 | entra `incomeEntries` (outras entradas do mês: tipo, nome e valor positivo); os arquivos das versões 1 a 4 entram com a tabela vazia |
| 6 | 2026-11-03, spec 103 | entra `incomeDocuments` (dados dos PDFs anexados: mês opcional, tipo, nome, tamanho, SHA-256, onde está e o caminho; o arquivo fica no armazenamento privado, fora do backup); os arquivos das versões 1 a 5 entram com a tabela vazia |
| 7 | 2026-11-05, spec 107 | `incomePayslips` ganha `netSalary` (obrigatório, zero ou mais: o líquido do holerite); `incomeEntries` aceita o tipo `MEAL_VOUCHER` (VA/VR recebido); `incomeMonths` perde `netIncome` e `mealVoucher`. Os arquivos das versões 1 a 6 são **convertidos** na restauração (regra abaixo) |
| 8 | 2026-12-08, spec 131 | entram `incomeStatements` (holerite transcrito: mês, empresa, referência, data de pagamento, totais e nome do arquivo) e `incomeStatementLines` (ordem, código, descrição, referência, valor e coluna); os arquivos das versões 1 a 7 entram com as duas vazias |

Conversão dos arquivos das versões 1 a 6 para a 7 (spec 107; a mesma regra da migração
`20261105100100_income_net_per_payslip`, em `domain/income-legacy.ts` e
`domain/income-backup-legacy.ts`, testada nos dois lados):

- o `netIncome` do mês (nulo vale 0) vai para **um** holerite do mês: o de tipo Salário, depois o de maior bruto,
  depois o mais antigo (e o de menor id); os outros recebem `netSalary` 0. O total de entradas do mês não muda;
- mês **sem holerite** e com `netIncome` maior que zero ganha uma entrada `OTHER` chamada "Líquido do mês (sem
  holerite)" com esse valor;
- `mealVoucher` maior que zero vira uma entrada `MEAL_VOUCHER`; zero ou nulo não gera nada;
- valor antigo negativo ou ilegível recusa o arquivo inteiro, sem gravar nada;
- a prévia da restauração avisa da conversão e lista os meses cujo líquido, com mais de um holerite, ficou
  em um só.

No banco, as colunas `income_months.net_income` e `meal_voucher` continuam existindo, sem uso e sem gravação,
como cópia do que havia antes da conversão (expandir e contrair: uma spec futura as remove depois que a produção
confirmar). O backup nunca as leva (`LEGACY_COLUMNS` em `application/income-backup.ts`).

Desde a [spec 099](../.ai/specs/099-negative-expense-values.md) (2026-11-03), as
colunas `cardSpend`, `pixSpend` e `mealVoucherSpend` de `incomeMonths` aceitam valor
negativo (estorno ou reembolso); as entradas continuam sem negativo (`netIncome` e `mealVoucher`, que a
versão 7 trocou pelo líquido do holerite e pela entrada de VA/VR).
A versão do arquivo não mudou: não há campo novo, e os arquivos antigos seguem
válidos. Um app anterior à spec recusaria um arquivo com saída negativa.

A tabela `document_extractions` ([spec 101](../.ai/specs/101-payslip-pdf-reading.md)), o registro
das chamadas à IA (tipo, provedor, modelo, tamanhos, sem o conteúdo), fica **fora** de todos os backups:
é registro operacional que dá o limite diário, não dado do usuário.

Na quarta rodada da spec 098 (2026-10-09, ainda local), os pagamentos guardam
só horas por adicional. Valores e DSR são derivados da base do holerite e do
calendário. Arquivos v4 locais antigos com `amount50`, `amount75`, `amount100`
e `dsrAmount` continuam aceitos, mas esses valores não são restaurados: a
prévia informa o recálculo e orienta guardar o arquivo original.

## Backup único: o arquivo completo

Desde a [spec 112](../.ai/specs/112-settings-sections-and-unified-backup.md) (2026-11-16), a Configuração tem **um** backup,
na Configuração: o usuário marca as áreas (Investimentos e, com a concessão, Gastos familiares e Recebimentos) e baixa um
arquivo só, no formato `prumo-backup-completo` (versão 1):

```json
{
  "format": "prumo-backup-completo",
  "version": 1,
  "exportedAt": "2026-11-16T17:46:00.000Z",
  "areas": {
    "investments": { "format": "prumo-backup", "version": 5, "…": "…" },
    "familyExpenses": { "format": "prumo-gastos-familiares", "version": 1, "…": "…" },
    "income": { "format": "prumo-recebimentos", "version": 7, "…": "…" }
  }
}
```

- cada valor de `areas` é **exatamente** o arquivo próprio da área, como a rota dela o entrega: versão, tabelas, conversões
  de versões antigas e conferência estrita são as de cada área (seções acima e abaixo). O envelope só guarda a ordem
  (`investments`, `familyExpenses`, `income`) e recusa o arquivo sem áreas, com área desconhecida, de versão mais nova ou
  com uma área que não seja o arquivo próprio dela;
- mudar o formato de uma área (roteiro "Como mudar o formato") **não** mexe no envelope. Só uma área nova com backup,
  ou uma mudança no próprio envelope, pede `FULL_BACKUP_VERSION` + 1 e uma linha em `BACKUP_AREAS`;
- o arquivo é **montado e dividido no navegador**, sem rota nova: exportar chama as rotas de download de cada área
  (`/api/backup`, `/api/gastos-familiares/backup`, `/api/recebimentos/backup`) e junta os resultados; importar divide o
  arquivo, confere cada área na rota `restore` dela (`check`) e, depois da confirmação, grava as marcadas, uma por vez
  (`apply`). Assim nenhum pedido passa do limite de 4,5 MB do corpo das funções da Vercel e cada área segue numa
  transação própria, com a concessão conferida no servidor;
- a importação **não é atômica entre áreas**: se uma falhar, as anteriores já foram restauradas (cada uma, por inteiro) e a
  tela avisa quais; repetir só o que faltou resolve;
- o **histórico de importações** não faz parte de nenhum arquivo: `backup_import_logs` (uma linha por área restaurada,
  ligadas pelo `groupId` da importação) é registro operacional, como `document_extractions`, gravado na transação de cada
  restauração e mostrado no card de backup da Configuração. A `data_imports` segue no arquivo da carteira, sem mudança de formato;
- os arquivos próprios de antes (um por área) continuam aceitos na importação e valem como um arquivo completo com uma
  área só; as rotas, os scripts (`pnpm backup:*`, `family:backup`, `income:backup`) e os testes seguem como eram. Os
  scripts de restauração também aceitam o arquivo completo e usam a área que lhes cabe (`areaFileOf`).

## Partes de uma área: o arquivo parcial

Desde a [spec 145](../.ai/specs/145-backup-groups-and-files-choice.md), Investimentos, Renda e Dieta se dividem em partes que se exportam e se restauram
sozinhas (`BACKUP_GROUPS`, `INCOME_BACKUP_GROUPS` e `DIET_BACKUP_GROUPS`, ao lado das tabelas de cada área):

| Área | Partes (chave) | Versão do arquivo parcial |
|---|---|---|
| Investimentos | Carteira (`portfolio`), Metas (`targets`) | 6 |
| Renda | Recebimentos (`income`), Horas extras (`overtime`) | 9 |
| Dieta | Dietas e alimentos (`plans`), Check-ins e fotos (`checkIns`), Fases e eventos (`phasesAndEvents`) | 3 |

- o arquivo com a área inteira **não mudou**: mesma versão, sem o campo `groups`. O parcial leva `groups` com as chaves, só as tabelas delas e a versão da tabela
  acima, para um app anterior recusá-lo em vez de tratar o resto como vazio;
- **a próxima mudança de formato destas áreas pula o número do parcial** (Investimentos vai para 7, Renda para 10, Dieta para 4), com um novo número também para o
  parcial, e a conferência passa a converter os dois;
- `GET <rota>?grupos=a,b` exporta só essas partes, e o `POST` da restauração aceita `groups`; sem ele, restaura tudo o que o arquivo traz. Uma parte também sai de um
  arquivo completo, mesmo antigo; pedir uma que o arquivo não traz é recusado;
- restaurar uma parte apaga e grava só as tabelas dela, na transação e com os bloqueios de sempre, e confere que nenhuma outra tabela da área perdeu linhas. O registro
  em `dataImports` é da Carteira; `backup_import_logs.groups` guarda as partes (vazio: a área inteira);
- uma parte só existe se nenhuma tabela dela aponta para fora: `tests/unit/backup-groups.test.ts` confere pelo `schema.prisma` e falha se uma tabela nova ficar sem parte.

## Restauração

Desde a [spec 054](../.ai/specs/054-derived-currency-and-single-target-plan.md),
as metas são uma só por usuário: a restauração grava só o plano vigente
(`isActive`) de `targetPlans`, com as metas dele, e deixa de fora as versões
anteriores que arquivos mais antigos trazem.

1. `check` confere o arquivo sem gravar e devolve o resumo (contagem por
   tabela, hoje e no arquivo, e o intervalo de competências);
2. `apply`, depois da confirmação, apaga os dados do usuário e grava os do
   arquivo numa única transação, com os bloqueios da virada de mês, da
   atualização de cotações e das metas padrão. As cotações compartilhadas não
   são apagadas: o arquivo só acrescenta as que faltam no mês ou no dia, sem o
   id dele. A restauração confere as contagens das tabelas da carteira e
   acrescenta uma linha em `dataImports`. Qualquer falha desfaz tudo;
3. um arquivo com `targetPlans` vazia ganha, depois da restauração, as metas padrão
   (cada grupo dividido em partes iguais entre as categorias da competência
   mais recente), como um banco novo
   ([spec 048](../.ai/specs/048-default-targets-and-quotes-button.md)). As
   metas são dados como os outros: ajustadas na Configuração, saem no próximo
   backup.

A conferência recusa outro formato, versão mais nova que a do app e tabela ou
campo desconhecido. Recusa também o arquivo **sem uma das tabelas** da carteira, em vez de
tratá-la como vazia, porque a restauração substitui tudo e apagaria os dados dela ([spec 145](../.ai/specs/145-backup-groups-and-files-choice.md));
as cotações de todos podem faltar, porque só são completadas. Vale igual em Gastos
familiares, Renda, Saúde e Dieta. Um arquivo de versão
anterior passa pelos passos de `UPGRADES` até a versão atual antes de ser
conferido.

## Histórico de versões

| Versão | Desde | Mudança |
|---|---|---|
| 1 | 2026-10-03, spec 042 | primeira versão, com as tabelas da importação do Excel |
| 2 | 2026-10-03, spec 047 | saem `importBatches`, `importSourceRows`, `importIssues` e os campos `sourceBatchId`, `sourceRowId`, `sourceSheet` e `sourceCell`; entra `dataImports` |
| 3 | 2026-10-03, spec 049 | saem `monthlyUpdateRuns` e `quoteUpdateResults`, sem uso; meses com status `IMPORTED` passam a `REVIEWED` |
| 4 | 2026-10-03, specs 051 e 052 | o arquivo passa a ser de um usuário: sai `userId`; saem `quoteRefreshRuns`, `quoteRefreshResults` e o `runId` de `dailyQuotes`; entra `manualQuotes`, vazia na conversão, porque até a versão 3 a cotação editada à mão ficava em `marketQuotes` |
| 5 | 2026-10-04, specs 056 a 060 | entra `positionTransactions` (movimentações das posições, com `transferId` nas liquidações), vazia na conversão; as posições ganham `openingQuantity`, a base do mês, igual à quantidade na conversão, e o estado do cálculo pelo CDI (`calculationStartDate`, `calculatedIncomeBrl`, `incomeCalculatedThrough`, `incomeCalculationError`), desligado na conversão; os ativos ganham `cashAccount`, `cdiPercent` e `appliedOn`, com padrão no banco. As taxas do CDI (`rate_observations`) são de todos e ficam fora do arquivo |
| 5 (sem nova versão) | 2026-11-16, spec 113 | `positionTransactions` ganha `amountUsd`, `exchangeRateBrl`, `amountUsdSource` e `exchangeRateSource`, todos opcionais (custo em dólar das compras e vendas de ativos em USD): arquivos antigos restauram sem conversão, e os campos ficam nulos |

## Como mudar o formato

Toda mudança no `prisma/schema.prisma` que acrescente, renomeie ou remova
tabela ou campo precisa passar pelo backup. Exemplo: as transações dentro das
posições, previstas no [backlog](../.ai/context/backlog.md).

1. **Schema e migração**: altere o schema e crie a migração (`pnpm db:migrate`,
   ou `prisma migrate dev --create-only` num schema de teste).
2. **Tabelas**: tabela nova da carteira entra em `BACKUP_TABLES`, na posição certa da
   ordem de gravação e com `shared` quando é de todos os usuários, e em
   `BACKUP_GROUPS` (uma das partes) e `TABLE_SPECS`, com o modelo, a tabela do banco, o
   `Prisma.<Modelo>ScalarFieldEnum`, os campos fora do arquivo em `omit` (o
   `userId` das tabelas da carteira), as chaves estrangeiras para outras
   tabelas do arquivo em `references`, os campos BigInt em `bigints` e os Json
   opcionais em `nullableJson`. Uma tabela de apoio fica com `label: null`; uma
   que interessa ao usuário ganha um rótulo no resumo da restauração. Dados
   públicos recarregáveis sem vínculo com a carteira podem ficar de fora,
   como o cadastro de símbolos e as taxas; registre aqui a exclusão e sua razão.
3. **Versão**: só campos opcionais ou com valor padrão novos são aceitos por
   arquivos antigos sem conversão, porque a ausência vira o padrão do banco.
   Campo obrigatório novo, campo ou tabela removidos ou renomeados e mudança
   de significado pedem `BACKUP_VERSION` + 1 e um passo em `UPGRADES[versão
   anterior]`, que transforma as tabelas da versão anterior nas da nova (veja
   o passo 1 → 2).
4. **Documento**: acrescente a linha no histórico de versões acima e atualize
   a lista de tabelas.
5. **Teste**: num schema de teste (`pnpm db:test-schema create teste`), crie
   um usuário (`pnpm auth:user create`), restaure um backup da versão anterior
   com `--user`, exporte de novo e compare as tabelas; confira o
   `tests/e2e/backup.spec.ts` e a ida e volta exata de um backup da versão
   nova.

## Saúde: arquivo próprio

Desde a [spec 120](../.ai/specs/120-health-medications.md), a Saúde (Remédios) tem o arquivo `prumo-saude`, versão 1, separado dos das outras
áreas e também parte do arquivo completo da Configuração (`BACKUP_AREAS`, área `health`). Mesmo padrão de Gastos familiares:

- código em `src/modules/health/domain/health-backup-format.ts` (formato, versão, tabelas na ordem de gravação) e `application/health-backup.ts`
  (exportar, conferir, restaurar); rotas `GET /api/saude/backup` e `POST /api/saude/backup/restore` (`mode: "check" | "apply"`), só com a área ligada;
- tabelas, na ordem: `medications` (nome, dose padrão, unidade, `archivedAt`) e `medicationDoses` (`takenAt` em ISO, dose daquele registro e motivo);
  doses como texto decimal com três casas (`"0.250"`), sem o `userId`;
- conferência estrita: formato e versão, tabela ou campo desconhecidos, dose entre 0 e 99.999 com até três casas, nome de 1 a 60 caracteres e único sem
  diferenciar caixa e acento, motivo de até 280, data a partir de 2000, ids únicos e toda dose apontando para um remédio do arquivo; qualquer falha recusa o
  arquivo antes de gravar;
- restaurar substitui só os remédios e as doses do usuário, numa transação, com ids que outro usuário já usa trocados por novos; as demais áreas, as áreas ligadas
  (`module_grants`) e a marca de mudança (`user_change_marks`) não entram no arquivo nem são tocadas;
- uma mudança nas tabelas da Saúde segue o roteiro acima, com `HEALTH_BACKUP_VERSION`.

## Dieta: arquivo próprio

Desde a [spec 137](../.ai/specs/137-health-diet.md), a Dieta tem o arquivo `prumo-dieta`, versão 2 ([spec 139](../.ai/specs/139-diet-food-catalog.md); a 1, sem o cadastro de alimentos, ainda restaura), no mesmo padrão da Saúde, e entra no arquivo completo
(`BACKUP_AREAS`, área `diet`):

- código em `src/modules/diet/domain/diet-backup-format.ts` e `application/diet-backup.ts`; rotas `GET /api/dieta/backup` e
  `POST /api/dieta/backup/restore` (`mode: "check" | "apply"`), só com a área ligada;
- tabelas, na ordem: `dietPhases`, `dietPlans`, `dietDayTypes`, `dietMeals`, `dietMealItems`, `dietFoods`, `dietItemFoods`, `dietAdjustments`, `dietCheckIns`, `dietPhotos` e `dietEvents`;
  dias como `"AAAA-MM-DD"`, instantes em ISO e decimais como texto com duas casas (`"72.40"`; o peso da unidade e do ml pode ter três);
- o JSON traz só os dados das fotos e dos PDFs, nunca o caminho no armazenamento; os arquivos vão ao lado, no `.zip` ([abaixo](#fotos-e-pdfs-o-zip)). Ao restaurar, o
  caminho é refeito para o usuário da sessão e conferido: o que não está guardado na conta nem veio no `.zip` não volta (a foto não é criada; a dieta volta sem o PDF), e a
  conferência avisa quantos são;
- conferência estrita, inteira antes de gravar: tabela ou campo desconhecidos, limites da tela, ids e rótulos repetidos, referências quebradas ou de outra dieta, fases
  sobrepostas e fim antes do início;
- restaurar substitui só a Dieta, numa transação, com ids que outro usuário já usa trocados por novos. Os arquivos das linhas substituídas continuam guardados, para
  um backup mais novo ainda os encontrar;
- uma mudança nas tabelas `diet_*` segue o roteiro acima, com `DIET_BACKUP_VERSION`.

## Fotos e PDFs: o .zip

Desde a [spec 138](../.ai/specs/138-backup-with-files.md), exportar com fotos da Dieta, PDFs de dietas ou holerites gera
`prumo-backup-completo-AAAA-MM-DD-HHMM.zip`:

- `backup.json`: o arquivo completo, igual ao `.json` de sempre;
- `dieta/fotos/`, `dieta/pdfs/` e `renda/holerites/`: cada arquivo com um nome legível que termina no id do dado. Só o id importa na volta: dá para abrir, olhar e
  compactar de novo, desde que os nomes fiquem.

As fotos e os PDFs são opcionais nos dois sentidos (spec 145). Exportar sem eles gera o `.json` e não baixa nenhum; importar sem eles não envia nenhum e usa os que já
estão guardados na conta, com o aviso de quantos não voltam.

O formato e a versão de cada área não mudam. Uma área nova com arquivos entra em `filesOfArea` (`src/modules/backup/domain/backup-files.ts`) e em
`src/modules/backup/application/backup-files.ts`.

## Treinos: arquivo próprio

Desde a [spec 144](../.ai/specs/144-health-training-garmin.md), os Treinos têm o arquivo `prumo-treinos`, versão 2, e entram no arquivo completo
(`BACKUP_AREAS`, área `training`):

- código em `src/modules/training/domain/training-backup-format.ts` e `application/training-backup.ts`; rotas `GET /api/treinos/backup` e
  `POST /api/treinos/backup/restore` (`mode: "check" | "apply"`), só com a área ligada;
- tabelas: `trainingDays`, `trainingActivities` (com os segundos em cada zona cardíaca) e `trainingHeartZones`, sem id e sem `userId` (a identidade é o dia e o id da atividade na Garmin);
- conferência estrita, inteira antes de gravar; restaurar substitui só os Treinos do usuário, numa transação;
- a versão 1, de antes das zonas ([spec 147](../.ai/specs/147-health-recovery-and-heart-zones.md)), continua entrando, com elas vazias até a próxima sincronização;
- uma mudança nas tabelas `training_*` segue o roteiro acima, com `TRAINING_BACKUP_VERSION`.

## Recuperação: arquivo próprio

Desde a [spec 147](../.ai/specs/147-health-recovery-and-heart-zones.md), a Recuperação tem o arquivo `prumo-recuperacao`, versão 1, e entra no arquivo
completo (`BACKUP_AREAS`, área `recovery`), nos moldes de Treinos: a tabela `recoveryDays`, sem id e sem `userId`; código em
`src/modules/recovery/domain/recovery-backup-format.ts` e `application/recovery-backup.ts`; rotas `GET /api/recuperacao/backup` e
`POST /api/recuperacao/backup/restore`. Uma mudança em `recovery_days` sobe `RECOVERY_BACKUP_VERSION`.
