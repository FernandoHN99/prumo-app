# 112 — Configuração por seções e backup único

Estado: **implementada e conferida localmente em 2026-11-16; as abas Geral e Investimentos foram substituídas pela [spec 116](116-adjustments-button-and-target-modal.md) (a Configuração ficou uma página só e as metas foram para um modal na Visão geral); o backup único e o histórico seguem como aqui** (na `dev`, sem publicação, sem migração); as quatro fases do
"Plano" estão feitas. Falta só o usuário conferir na `dev`/produção com os dados reais (ver "Verificação").
Origem: pedido do usuário em 2026-11-16: os botões de importar e exportar backup estão espalhados pelas telas (Gastos
familiares, Recebimentos e a Configuração); a Configuração deve reunir as configurações, com a parte de cada área
dentro dela, e o usuário sugeriu **um único backup**, onde se escolhe quais áreas exportar ou importar. Respostas dadas na
mesma data: o backup sai **num arquivo só** com as áreas marcadas, e **só o backup** deixa as telas (Regras de horas
extras e a gestão de pessoas de Gastos familiares ficam onde estão).
Ajuste do usuário em 2026-11-16, depois da primeira entrega: as seções não ficam como selos no canto direito, e sim em
**abas centralizadas no topo**, como as de Investimentos antes da barra lateral; **Geral é a principal** (a que abre);
e o **histórico de backups importados** sai de Investimentos e vai para o card de backup da Geral. Terceira rodada (2026-11-17):
**Importar é o botão verde e Exportar o escuro**; as **áreas do backup saem da tela** e são escolhidas num **modal ao
exportar** (com uma área só, exporta direto); e o **histórico mostra o tipo** de cada backup importado, com uma linha-mãe por
importação e as áreas restauradas embaixo, pronto para backups futuros.
Objetivo: abrir a Configuração em abas (Geral e Investimentos) e trocar os três backups por um, na seção Geral.

## Fatos observados

- A Configuração (`src/app/configuracao/page.tsx`) é o editor de metas da carteira (`TargetEditor`) com o painel de
  backup da carteira, as Conexões com o Claude e a Conta no fim da coluna principal.
- Gastos familiares e Recebimentos têm cada um um botão "Backup" no topo, que abre um diálogo próprio
  (`FamilyBackupDialog`, `IncomeBackupDialog`). Horas extras não tem botão de backup.
- Cada área tem o formato e as rotas próprios: `meu-portfolio-backup` (versão 5, `/api/backup`),
  `meu-portfolio-gastos-familiares` (versão 1, `/api/gastos-familiares/backup`) e `meu-portfolio-recebimentos`
  (versão 7, `/api/recebimentos/backup`); cada rota tem `restore` em dois passos (`check` e `apply`), com a concessão da
  área conferida no servidor. O arquivo da carteira já chegou a 1,5 MB.
- As funções da Vercel limitam o corpo do pedido e da resposta a 4,5 MB; as restaurações são rotas (e não Server
  Actions) porque o arquivo passa de 1 MB.
- Nada na tela de Investimentos, Gastos ou Recebimentos além do botão depende de o backup estar ali, exceto os
  convites dos estados vazios (`empty-portfolio.tsx` leva a `/configuracao#backup`).

## Decisões

1. **Configuração em duas abas**, centralizadas numa linha abaixo do topo (`SettingsTabs`, o controle segmentado das
   abas antigas de Investimentos; sem subitens novos na barra lateral): **Geral** (`/configuracao`, a principal:
   Backup dos dados com o histórico de importações, Conexões com o Claude e Conta) e **Investimentos**
   (`/configuracao?secao=investimentos`: metas da carteira como hoje, com `?mes=`). Valor desconhecido de `?secao=`
   cai na Geral. Em tela larga (`xl`), a Geral tem duas colunas, como as das metas em Investimentos: o backup à esquerda
   e as Conexões com o Claude e a conta à direita (antes era uma coluna estreita à esquerda, com a direita vazia);
   abaixo de `xl`, uma coluna só. Trocar de aba com meta por salvar pergunta antes de descartar (`confirmDiscardChanges`). Código em
   `src/modules/settings/` (`domain/sections.ts`, `ui/settings-tabs.tsx`); o `AppShell` ganhou o slot `tabs`. Gastos familiares e Recebimentos não
   ganham seção: sem o backup, não sobrou configuração própria deles; a estrutura comporta uma seção por área quando
   houver. As Conexões com o Claude ficam em Geral porque valem para a conta toda, não para uma área.
2. **Backup único** na seção Geral. Exportar: o usuário marca as áreas (só as que ele pode usar: Investimentos, e as
   outras com a concessão; todas marcadas de início) e baixa **um arquivo**
   `meu-portfolio-backup-completo-AAAA-MM-DD-HHMM.json`. Importar: um arquivo; o app aceita o arquivo completo e
   também os três arquivos antigos de cada área (sem formato novo para eles); o diálogo mostra cada área do arquivo com o
   resumo "Hoje × No backup", e o usuário desmarca as que não quer restaurar. Uma área do arquivo para a qual ele não
   tem concessão aparece desabilitada, com o aviso.
3. **Formato do arquivo completo** (`meu-portfolio-backup-completo`, versão 1): um envelope
   `{ format, version, exportedAt, areas: { investments?, familyExpenses?, income? } }` em que cada área é **exatamente**
   o arquivo próprio dela (mesma versão, mesma conversão de versões antigas, mesma conferência estrita). Mudar o formato de
   uma área continua seguindo [docs/backup-format.md](../../docs/backup-format.md), sem mexer no envelope. Código puro,
   sem banco, em `src/modules/backup/domain/full-backup-format.ts`.
4. **O arquivo é montado e dividido no navegador, sem rota nova**: a exportação chama as três rotas de download atuais
   e junta os resultados; a importação divide o arquivo e envia cada área à restauração própria dela. Razões: cada pedido
   fica abaixo do limite de 4,5 MB da Vercel (um arquivo completo num pedido só poderia passar dele), cada área segue
   numa transação própria e as concessões e conferências das rotas atuais não mudam.
5. **Restauração de várias áreas não é atômica entre áreas.** O app confere (`check`) todas as áreas do arquivo antes de
   gravar qualquer uma; depois grava as marcadas, uma por vez (Investimentos, Gastos familiares, Recebimentos). Se uma
   falhar, as anteriores já estão restauradas (cada uma é desfeita por inteiro dentro dela): a tela diz o que foi restaurado
   e o que falhou, e o usuário repete só o que faltou.
6. **Saem** o painel `BackupPanel`, `FamilyBackupDialog`, `IncomeBackupDialog` e os botões "Backup" de Gastos familiares
   e Recebimentos. Nos estados vazios das três áreas, o convite leva à seção Geral. Ficam como estão as rotas
   `/api/backup`, `/api/gastos-familiares/backup` e `/api/recebimentos/backup` (e `restore`), usadas pelo novo painel,
   pelos testes e pelos scripts (`pnpm backup:*`).
7. Sem migração e sem mudança nos formatos por área nem em `BACKUP_VERSION`.
8. **Histórico de importações na Geral, por importação e área** (ajustes do usuário): o painel "Versões" de Investimentos
   saiu, e o card de backup mostra até 12 importações, da mais recente: a linha-mãe ("Backup importado", exportado em,
   importado em) e, embaixo, as áreas que ela restaurou com a versão do arquivo (Investimentos v5, Gastos familiares v1...).
   **Tabela nova `backup_import_logs`** (migração `20261117120000_backup_import_log`): uma linha por área restaurada, ligadas
   pelo `groupId` (o navegador gera um UUID por importação e o manda a cada rota `restore`; sem ele, a restauração é uma
   importação só, como nos scripts). `area` é texto com as chaves de `BACKUP_AREAS`, então uma área nova com backup aparece
   sem migração e sem mudar a tela (`importAreaLabel`; chave desconhecida aparece como está). A linha é gravada **dentro da
   transação** de cada restauração (`restoreBackup`, `restoreFamilyBackup`, `restoreIncomeBackup`). É registro operacional:
   fora de todos os backups e do MCP (`EXCLUDED_MODELS`); a migração copia o histórico de `data_imports` para lá como
   importações de Investimentos. A `data_imports` continua sendo gravada e fazendo parte do backup da carteira (formato
   inalterado), mas a tela só lê o novo registro.
9. **Botões e modal**: o destaque verde é de Importar; Exportar é o botão escuro. Exportar abre o modal "Exportar backup" com as
   áreas (todas marcadas), Cancelar e Exportar; o card não tem mais caixas de seleção.

## Fora do escopo

- Mover as Regras de horas extras ou a gestão de pessoas de Gastos familiares para a Configuração (decisão do usuário).
- Seção própria de Gastos familiares ou Recebimentos na Configuração (nada a mostrar nela hoje).
- Rota de servidor para o arquivo completo, compactação (zip), backup agendado e script de terminal para o arquivo
  completo (os scripts por área seguem valendo).
- Restauração atômica entre áreas.

## Plano

Fase 1 — **formato** (feito quando os testes unitários passarem): `full-backup-format.ts` com o descritor das áreas,
`buildFullBackup`, `readBackupFile` (completo ou arquivo antigo de uma área) e `fullBackupFileName`; testes em
`tests/unit/full-backup-format.test.ts`.

Fase 2 — **tela**: cliente das rotas por área, resumo normalizado da conferência (`backup-summary.ts`), `BackupSection`
(exportar com marcação, importar com diálogo por área), `SettingsSectionNav`, a página `/configuracao` em duas seções,
sem o `BackupPanel`.

Fase 3 — **retirar os botões** de Gastos familiares e Recebimentos (e os diálogos) e apontar os convites dos estados
vazios para `/configuracao?secao=geral`.

Fase 5 — **ajuste do usuário** (abas centralizadas, Geral como principal, histórico na Geral): `src/modules/settings/`,
`AppShell` com `tabs`, `backup-history.ts`, o painel "Versões" saiu do `TargetEditor`, e os e2e passaram a abrir
Investimentos por `?secao=investimentos`.

Fase 6 — **terceira rodada** (botões invertidos, modal de exportar, histórico por importação e área): `BackupImportLog`
no schema e a migração, `domain/import-history.ts` (agrupamento, rótulos e `parseImportId`, com testes), gravação nas três
restaurações, `importId` nas rotas `restore` e no cliente, `BackupSection` com o modal e o histórico em grupos.

Fase 4 — **testes e documentos**: e2e do backup (exportar completo, importar completo e arquivo antigo, cancelar,
recusar), os e2e que abriam `/configuracao` para Conexões e Conta (agora `?secao=geral`), estouro horizontal em Geral;
`docs/backup-format.md`, [Estado atual](../context/current-state.md), índice de specs e guia de estilos.

Como retomar: nada pendente no código; ver "Verificação" para o que foi e o que não foi conferido.

## Verificação

Em 2026-11-16, sobre o servidor `recebimentos-teste` (porta 3120, schema `teste`; o usuário de `.env.teste` recebeu
Gastos familiares e Recebimentos só durante a conferência e perdeu as concessões depois):

- `pnpm check` (lint e tipos) passou; unitários novos `full-backup-format` (10) e `backup-summary` (4) passaram.
- e2e novos e ajustados (desktop, Android e iPhone): `backup.spec.ts` (seções; exportar completo e desmarcar uma
  área; conferir o arquivo completo e cancelar; arquivo antigo de uma área; recusas; área sem acesso desabilitada;
  Gastos e Recebimentos sem o botão; **importar o arquivo completo numa conta nova do schema de teste**, com o link do
  estado vazio, só as áreas marcadas gravadas), `settings-horizontal-overflow` (a seção Geral de 320 a 430 px),
  `mcp-connect` e `auth` (agora em `?secao=geral`), `area-navigation` e `target-settings-adjustments`: passaram.
- Capturas conferidas: a seção Investimentos com os selos no cabeçalho, a Geral (desktop e 390 px), o diálogo de
  importação com uma tabela por área e o estado vazio de Gastos familiares com "Importar backup".
- Falhas que **não** vêm desta spec: `home.spec` (filtros de posições e tabela de classes), `quotes-page.spec` (botão de
  Posições e job) e `nav-trail.spec` (posição "Porquinho") falham nos três perfis por dados do schema `teste` ("21 de 21
  posições", "Bitcoin 01", "Porquinho" não existem ali); são telas que esta spec não toca e não foram rodadas num
  baseline limpo.
- **Não conferido**: a restauração de várias áreas **com dados** (o usuário dos testes não tem lançamentos de Gastos nem
  Recebimentos no `teste`, então essas duas áreas foram restauradas vazias; as rotas delas não mudaram), a importação
  no Safari do iPhone real e a conferência na `dev` com os dados reais do usuário. Revisão independente (Codex) não
  rodada: a spec não mexe em dinheiro, modelo de dados nem escopo por usuário no servidor (as rotas e as concessões são
  as de antes).

Arquivos tocados: `src/modules/backup/` (`domain/full-backup-format.ts`, `ui/backup-section.tsx`, `ui/backup-client.ts`,
`ui/backup-summary.ts`, `ui/settings-section-nav.tsx`, `ui/import-backup-link.tsx`; `backup-panel.tsx` saiu),
`src/app/configuracao/page.tsx`, `src/modules/portfolio/ui/target-editor.tsx` e `empty-portfolio.tsx`,
`src/modules/family-expenses/ui/family-ledger.tsx` e `src/modules/income/ui/income-workspace.tsx` (sem os botões;
`family-backup-dialog.tsx` e `income-backup-dialog.tsx` saíram), `scripts/backup.ts`, `scripts/family-expenses.ts`,
`scripts/income.ts` (aceitam o arquivo completo), testes em `tests/unit/` e `tests/e2e/`, e os documentos
`docs/backup-format.md`, `docs/style-guide.md`, `AGENTS.md` e `.ai/context/current-state.md`.

Ajuste das abas, de Geral como principal e do histórico (2026-11-16, mesmo servidor `recebimentos-teste`): `pnpm check` dos
meus arquivos (lint e tipos) sem erros e unitário `settings-sections` (3) passou; o `pnpm check` inteiro falha só por
`tests/unit/compensation-*.test.ts` de outro chat (módulo `compensation` ainda inexistente). e2e (desktop, Android e
iPhone): 126 passaram, 26 pulados e 5 falharam, todas fora desta spec: `nav-trail` (posição "Porquinho" não existe no
`teste`, igual à rodada anterior) e `iphone-mobile-review` "formulário da posição" (tela de Posições, que não foi
tocada; não rodei num baseline limpo). Passaram os novos: abas centralizadas e na ordem Geral, Investimentos; histórico
na Geral e ausente de Investimentos; trocar de aba com meta por salvar pede confirmação. Capturas conferidas (desktop e
390 px). Concessões temporárias do usuário de teste revogadas.
