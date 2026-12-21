# 120 — Saúde: Remédios (contador de doses, histórico e gráfico)

Estado: **plano aprovado pelo usuário em 2026-11-24; as seis fases feitas e conferidas localmente (1 a 3 em 2026-11-25; 4 a 6 em 2026-12-07);
no ar desde 2026-12-07.** Em 2026-12-07 o usuário pediu, antes das fases 4 a 6, as áreas opcionais ([spec 121](121-optional-areas.md)) e as telas ao vivo
([spec 122](122-live-refresh.md)), feitas antes delas. Falta: importar o histórico do WhatsApp. Média/grande e sensível (modelo de dados novo, escopo por usuário, dados de saúde,
MCP com escrita).
Origem: pedido do usuário em 2026-11-24 (`/new-task`): um subgrupo novo, **Saúde**, na barra lateral, e nele a primeira tela,
**Remédios**: um contador fácil em que ele aperta um botão e fica registrado, no histórico, que tomou o remédio naquele dia, com
um motivo opcional; cada remédio tem uma dose própria (alprazolam: 0,25 mg), que a tela mostra ao registrar; um gráfico do
consumo, filtrado por mês, no estilo dos cards e gráficos que o app já tem; e um lugar para escolher o remédio, cadastrar
outros e configurar a dose de cada um. O histórico antigo está no WhatsApp do usuário e entra depois, pelo Claude.

Respostas da rodada de perguntas (2026-11-24): **acesso só com concessão** (módulo novo `HEALTH`, como Recebimentos); **o MCP
entra nesta entrega** (leitura e escrita), para o Claude lançar o histórico do WhatsApp depois com as mesmas validações da tela.

## Decisões

Tomadas pelo arquiteto a partir do pedido; o usuário pode vetar qualquer uma ao aprovar o plano.

- **Navegação.** Grupo novo **Saúde** na barra lateral, entre Finanças e Ferramentas, com a área **Remédios** (`key: "medications"`,
  tela `medications`, rota `/remedios`, concessão `HEALTH`). Uma tela só (como Gastos familiares); título grande "Remédios",
  texto pequeno de cima "Saúde", hambúrguer no título no celular, `AdjustmentsButton` ("Ajustes") no cabeçalho.
- **Acesso.** `AppModule.HEALTH` (migração `ALTER TYPE … ADD VALUE`). Sem a concessão a área não existe: página, ações, rotas,
  backup e MCP respondem 404 / recusam, conferido no servidor por `assertModuleAccess("HEALTH")` num `getHealthDb()` (único
  caminho às tabelas). **Revisado em 2026-12-07 pela [spec 121](121-optional-areas.md):** a concessão não é mais dada pelo dono do servidor; o
  usuário liga "Remédios" na seção "Áreas" da Configuração (a resposta "só com concessão" da rodada de perguntas ficou superada). Na produção, a
  migração continua dependendo de aprovação do usuário.
- **Modelo** (todas as linhas com `userId`, chaves estrangeiras compostas com o usuário, como as demais áreas pessoais):
  - `Medication` (`medications`): `name` (1 a 60, único por usuário sem diferenciar caixa e acento: `normalizedName`),
    `defaultDose` `Decimal(9,3)` (> 0), `unit` (enum `DoseUnit`: `MG`, `MCG`, `G`, `ML`, `DROPS`, `UNITS`), `archivedAt` nulo.
  - `MedicationDose` (`medication_doses`): `id` (UUID gerado pela tela ao abrir o diálogo: é a idempotência; repetir o envio
    não duplica, como em Gastos familiares), `medicationId`, `takenAt` `timestamptz` (o instante), `amount` `Decimal(9,3)`
    (> 0; **a dose de cada registro fica guardada**: mudar a dose padrão nunca altera o passado), `reason` opcional (até 280).
    Índice `(userId, medicationId, takenAt)`. A chave do remédio é `onDelete: NoAction` (como as demais chaves compostas com
    o usuário): não deixa apagar um remédio com doses, e apagar o usuário não trava na ordem do cascateamento.
  - CHECKs na migração (como a spec 117): dose padrão e dose do registro positivas e até 99999, nome não vazio.
  - **Sem dado do usuário na migração**: o Alprazolam 0,25 mg é cadastrado por ele na tela (estado vazio) ou por mim pelo MCP
    depois da publicação, com o OK dele.
- **Dia e hora.** O dia de uma dose é o do relógio de São Paulo (`BUSINESS_TIME_ZONE`): a dose das 00:30 pertence ao dia novo.
  O mês de um filtro vai da meia-noite do dia 1 em São Paulo à do mês seguinte. Agrupar por dia e por mês é função pura do
  domínio, com teste (inclusive a virada de dia e de mês perto da meia-noite em UTC). Sem coluna derivada de data.
- **Registrar** (o fluxo principal, dois toques): botão principal **"Registrar dose"** abre um diálogo (folha de baixo no celular)
  com a **dose já preenchida** (a padrão do remédio, com a unidade, editável), o **motivo** opcional e a linha **"Quando:
  agora"**, que ao toque abre data e hora (`DatePicker` + hora) para lançar uma dose do passado. **Salvar** grava e atualiza
  cards, gráfico e histórico. Não aceita data futura (tolerância de 5 minutos para o relógio) nem anterior a 2000.
- **Histórico** (painel `premium-panel`): as doses do período, da mais recente à mais antiga, agrupadas por dia (cabeçalho do
  dia com o total do dia), cada linha com hora, dose, motivo e **lápis** e **lixeira** (spec 043). Editar abre o mesmo diálogo;
  apagar pede confirmação (sem Desfazer: o MCP também não tem). Mostra até 50 doses e "Ver mais".
- **Cards** (`KpiCard`, o padrão da spec 090), do período escolhido: **Doses** (contagem; com um mês único, a diferença para o
  mês anterior no detalhe), **Total** (na unidade do remédio), **Dias com dose** ("12 de 24 dias") e **Última dose** (data e hora,
  do remédio inteiro, sem depender do período). Sem pedido de cor semântica: valor neutro.
- **Gráfico**: barras, uma série (total por dia num mês único; total por mês em vários meses ou "Ano todo"), eixo do valor
  começando em zero, cor `primary` (não é alta nem queda, então sem o azul e o laranja de Investimentos), tooltip no toque e no
  mouse (`use-touch-tooltip`), tabela acessível e legenda como no guia de estilos. O usuário é daltônico: nada depende só de cor.
- **Período**: `YearMonthPicker` (anos, meses do ano, vários meses e "Ano todo") embaixo do título, igual a Gastos familiares; abre
  no mês corrente de São Paulo. O remédio escolhido e o período ficam na URL (`?remedio=`, e a seleção de meses como em Gastos
  familiares), então recarregar e compartilhar o endereço mantêm a tela.
- **Remédios**: uma fileira de selos (`filterBadge`) com os remédios ativos, o escolhido preenchido, e um selo **"+ Novo
  remédio"** que abre um modal (nome, dose padrão, unidade). **Ajustes** abre o modal do remédio escolhido: nome, **dose padrão**,
  unidade, **Arquivar/Reativar** e **Excluir**. A unidade fica travada depois da primeira dose (o histórico não pode mudar de
  grandeza); remédio com doses não se exclui, só se arquiva (arquivados saem da fileira e voltam por um selo "Arquivados (N)").
  Sem remédio algum: estado vazio padrão (ícone, uma frase e o botão de cadastrar).
- **Backup**: a área entra no backup único (spec 112, regra do projeto para dado novo): arquivo próprio
  `meu-portfolio-backup-saude`, versão 1, tabelas `medications` e `medicationDoses`, rotas `/api/saude/backup` e
  `/api/saude/backup/restore` (conferir e aplicar, como as de Gastos familiares), item "Saúde" em `BACKUP_AREAS` com `module:
  "HEALTH"`. Restaurar substitui só os dados de Saúde. Documentado em `docs/backup-format.md`.
- **MCP** (specs 109 e 111): o catálogo ganha a área `saude` (`Medication`, `MedicationDose`; concessão `HEALTH`), então
  `listar_tabelas`, `consultar_tabela` e `agregar_tabela` já a enxergam para quem tem a concessão. Ferramentas novas, todas
  chamando as **mesmas funções de `application/` e os mesmos esquemas zod** da tela (a ação só os importa), com a concessão
  conferida em cada chamada e o "antes e depois" de cada gravação:
  - `resumo_remedios` (leitura): doses e total por dia ou por mês, no relógio de São Paulo, do remédio e período pedidos;
  - `salvar_remedio` (cria; com `id`, altera nome, dose padrão, unidade e arquivamento);
  - `excluir_remedio` (duas etapas com código; só sem doses);
  - `registrar_doses` (de 1 a 200 doses num lote atômico, cada uma com `requestId`, `takenAt`, `amount` opcional que cai na dose
    padrão e `reason`; é o caminho do histórico do WhatsApp);
  - `corrigir_dose` (data e hora, dose, motivo);
  - `apagar_doses` (duas etapas com código).
  O log do servidor MCP não pode gravar dose, motivo nem nome de remédio; só o nome da ferramenta, como hoje.
- **Segurança e privacidade**: tabelas em `OWNED_MODELS` (escopo por usuário em toda consulta), nunca por `getPrismaClient` direto;
  Server Actions com sessão e zod, como as demais; entrada do backup e do MCP validada pelos mesmos esquemas; nenhum dado de
  saúde vai a serviço externo (nem ao Gemini) e nenhum aparece em logs. Revisão com a
  [Security Audit](../../.claude/skills/security-audit/SKILL.md) em modo orientação nas fronteiras: concessão, escopo por usuário,
  escrita pelo MCP e restauração do backup.
- **Sem aviso clínico.** O app é um registro; não calcula "dose máxima", não alerta nem orienta tratamento.

## Fora do escopo

- Importar o WhatsApp (próxima etapa, depois desta, pelo `registrar_doses`); lembretes e notificações; meta ou limite de consumo;
  interação entre remédios; receitas e anexos; compartilhar com outra pessoa; outras telas do grupo Saúde.
- Roteiro de terminal para o backup de Saúde (`pnpm health:backup`): o backup pela Configuração basta.
- Publicação, migração e concessão **na produção** (dependem de aprovação do usuário); snapshot do Neon depois do deploy
  segue a regra de [Produção](../context/production.md).

## Plano

Tarefa grande: seis fases, cada uma conferida antes da próxima, com esta spec como ponto de retomada (cada fase termina
registrando o que foi feito, o que falta e como retomar; sugerida uma sessão nova entre as fases 3 e 4).

1. **Modelo, acesso e navegação.** `schema.prisma` (`HEALTH`, `DoseUnit`, `Medication`, `MedicationDose`) e migração com os CHECKs;
   `OWNED_MODELS`; `areas.ts` (grupo Saúde, área Remédios, `AreaKey` e `PageKey`) e o teste de áreas; página `/remedios` com
   `requireModulePage("HEALTH")`; `scripts/access.ts` com a área `saude`; concessão local do dono; `pnpm db:migrate` e
   `db:generate` no ambiente local.
2. **Domínio e aplicação** (`src/modules/health/`): `domain/` (dose em milésimos, formato e leitura "0,25", unidades, agrupar
   por dia e mês em São Paulo, resumo do período, normalização do nome); `application/` (`health-db.ts` com
   `assertModuleAccess("HEALTH")`, `health-input.ts` com os esquemas, `health-editing.ts` com as regras, `get-health-view.ts`);
   Server Actions em `src/app/actions/health.ts`. Testes unitários do domínio e de integração no schema `teste`.
3. **Tela.** `HealthShell`/`HealthWorkspace`, seletor de remédios, `YearMonthPicker`, cards, gráfico, histórico, diálogos de
   dose, de remédio e de ajustes, estado vazio; guia de estilos atualizado; conferida no navegador, larga e no celular.
4. **Backup.** Formato, leitura e restauração, rotas, item em `BACKUP_AREAS` e no resumo da Configuração, `docs/backup-format.md`;
   teste de ida e volta e de usuário sem a concessão.
5. **MCP.** Catálogo e `AREA_MODULES`, `resumo_remedios` e as ferramentas de escrita sobre as funções da fase 2, "antes e depois",
   teste de integração no estilo de `mcp-write-family`, e conferência do que o log do servidor registra.
6. **Fechamento.** E2E (servidor `saude-teste`, porta 3150, no `launch.json`) nos três perfis; revisão independente (Codex +
   Security Audit em orientação); `src/modules/health/AGENTS.md`, `AGENTS.md` da raiz, `current-state.md`, a tabela de
   `docs/architecture.md`, `docs/style-guide.md` e o índice desta spec.

## Registro das fases

**Fase 1 (2026-11-25).** Feita: `AppModule.HEALTH`, enum `DoseUnit`, modelos `Medication` e `MedicationDose` e a migração
`20261125024826_health_medications` (com os CHECKs: dose padrão e dose do registro entre 0 e 99999, nome não vazio e até 60,
motivo até 280); `Medication` e `MedicationDose` em `OWNED_MODELS` (`src/lib/user-db.ts`); grupo Saúde e área Remédios em
`areas.ts` (ícone `PillIcon`); `pnpm auth:access grant|revoke <e-mail> saude`; página `/remedios` com `requireModulePage("HEALTH")`
e só o cabeçalho (o conteúdo é da fase 3); servidor `saude-teste` (porta 3150) no `.claude/launch.json`. Aplicada no `public` local
e no schema `teste`. **Como retomar:** a fase 2 começa em `src/modules/health/` (`domain/`, `application/`) e em
`src/app/actions/health.ts`; `getHealthDb()` ainda não existe (as tabelas só têm o escopo do `user-db`).

**Fase 2 (2026-11-25).** Feita, em `src/modules/health/`: `domain/dose.ts` (dose em milésimos, `parseDoseInput`, formatos, unidades,
nome normalizado), `domain/time.ts` (dia, mês e hora no relógio de São Paulo, `parseTakenAt`, formatos de dia e data), `domain/summary.ts`
(`summarizePeriod`, `groupDosesByDay`); `application/health-db.ts` (`getHealthDb`/`getHealthContext`, que conferem `HEALTH`),
`health-input.ts` (esquemas zod compartilhados com o MCP: dose texto ou número, `takenAt` em hora de São Paulo ou com fuso, motivo até
280), `health-editing.ts` (`createMedication`, `updateMedication`, `setMedicationArchived`, `deleteMedication`, `registerDoses`,
`updateDose`, `deleteDoses`, com as regras da seção Decisões) e `get-health-view.ts` (`getHealthView`: remédios, escolhido, resumo,
mês anterior, última dose e histórico por dia); Server Actions em `src/app/actions/health.ts`. **Adiantado da fase 5:** o catálogo do
MCP já traz `Medication` e `MedicationDose` (área `saude`, concessão `HEALTH`), porque o teste do catálogo exige decisão para cada
modelo; as ferramentas de resumo e de escrita seguem na fase 5. **Como retomar:** a fase 3 monta a tela em
`src/modules/health/ui/` sobre `getHealthView` e as ações; `medications-workspace.tsx` hoje só tem o cabeçalho, e a página `/remedios`
ainda não lê `?remedio=` nem os meses da URL.

**Fase 3 (2026-11-25).** Feita, em `src/modules/health/ui/`: `medications-workspace.tsx` (estado, URL e layout), `dose-dialog.tsx` (registrar,
corrigir e apagar), `medication-dialog.tsx` (novo remédio e Ajustes), `dose-chart.tsx` (recharts, uma série em `primary`), `dose-history.tsx`,
`health-format.ts`; a página `/remedios` lê `?remedio=`, `?meses=` (lista separada por vírgula), `?multimes=1` e `?limite=`. Diferenças do
plano: os diálogos são centrados (como os de Gastos familiares), não folha de baixo; `HISTORY_PAGE_SIZE` mora em `domain/summary.ts` (um
componente cliente não pode importar o módulo que lê o banco); `getHealthView` devolve também `months` (os doze meses de cada ano, do
primeiro com dose até o corrente) para o seletor. Atalho de teclado "n" não foi feito. Guia de estilos atualizado. **Como retomar:** a
fase 4 (backup) segue o padrão de `family-backup.ts` e `full-backup-format.ts`; a tela já está pronta para receber dados importados.

**Fase 4 (2026-12-07), feita.** Arquivo próprio `meu-portfolio-saude` (versão 1; o nome do plano, `meu-portfolio-backup-saude`, ficou fora para seguir os das
outras áreas): `domain/health-backup-format.ts`, `application/health-backup.ts` (exportar numa leitura consistente, conferência estrita campo a campo, restauração
numa transação com trava consultiva `HEALTH_RESTORE_LOCK_KEY`, ids que outro usuário já usa trocados, uma linha do histórico de importações com `area: "health"`)
e as rotas `/api/saude/backup` e `/api/saude/backup/restore` (concessão `HEALTH`, só o tipo do erro no log). A área entra em `BACKUP_AREAS`, então o modal
"Exportar backup" da Configuração lista "Saúde" (visto no navegador interno do app) e o arquivo completo a carrega; `describeRestored` e o resumo
"Hoje × No backup" ganharam a Saúde (intervalo em dias). `docs/backup-format.md` atualizado. **Como retomar:** a fase 5 (MCP) segue `write-tools-family.ts`;
o catálogo de leitura já está pronto.

**Fase 5 (2026-12-07), feita.** `src/modules/mcp/application/health-tools.ts`: `resumo_remedios` (leitura: doses, total e dias com dose por remédio, por
dia ou mês, no relógio de São Paulo) e, só com o escopo `escrita`, `salvar_remedio` (cadastra ou altera só os campos enviados, com arquivar), `excluir_remedio`
(duas etapas, só sem doses), `registrar_doses` (1 a 200 numa transação, `requestId` por dose), `corrigir_dose` e `apagar_doses` (duas etapas, até 100). Todas
chamam as funções e os esquemas da tela, conferem a área (também na primeira etapa), devolvem o "antes e depois" (`snapshotMedications`, `snapshotDoses`) e atualizam
`/remedios`; `HealthEditError` entrou nas regras que viram mensagem. As instruções do servidor ganharam a Saúde. O log do servidor segue só com o nome da ferramenta,
o tempo e o tipo do resultado. **Para o histórico do WhatsApp:** `salvar_remedio` e `registrar_doses` (hora de São Paulo), em lotes de até 200.

**Fase 6 (2026-12-07).** `src/modules/health/AGENTS.md`, mapa de áreas e MCP em `docs/architecture.md`, `current-state.md`, índice; revisão independente e e2e
(abaixo). O resultado da revisão e dos e2e está na Verificação.

## Verificação

**Fechamento (2026-12-07, schema `teste`, servidor `saude-teste`; nada nos dados reais).** `pnpm check` limpo, 387 testes unitários e os 21 arquivos de
integração aprovados. E2E: Saúde, áreas, telas ao vivo e backup em Chrome desktop, Android e iPhone/WebKit; no computador também o MCP e as telas de
Investimentos, menu, CLT × PJ e Previdência. As últimas repetições das telas da Saúde, do backup e da atualização ao vivo passaram em computador e iPhone
(43 de 43). Telas olhadas no navegador interno do app (computador e celular).

**Revisão independente (focada, somente leitura)** do backup, das ferramentas do MCP e do `LiveRefresh`: nada importante; seis observações, todas corrigidas
com teste: UUID em maiúsculas agora é o mesmo pedido (idempotência no lançamento do histórico); a restauração exige as duas tabelas, datas com fuso e nunca
futuras; data impossível com fuso (30/02) é recusada em vez de virar março; `salvar_remedio` com id inexistente ou sem nada a mudar não responde sucesso; a
falha interna das ferramentas de Saúde vai para o log só com o tipo do erro.

**Não verificado:** produção (migrações `health_medications`, `area_toggle_*` e `live_change_marks*` dependem de aprovação), o Claude real lançando doses e um
iPhone físico.

**Fase 5:** `tests/integration/mcp-write-health.test.ts` (9 testes: lista por escopo e anotações; cadastro, repetição e alteração parcial; lote em hora de São Paulo,
idempotência e tudo ou nada; resumo por mês e dia; correção parcial; duas etapas e remédio com doses só arquiva; sem a área nada lê nem grava, nem na primeira etapa;
escopo entre usuários; tabelas só com a área ligada); `mcp.test.ts` e `mcp-write.test.ts` com a ferramenta nova; os demais testes do MCP seguem verdes.

**Fase 4:** `tests/integration/health-backup.test.ts` (7 testes: sem a área tudo recusado; ida e volta exata, idempotente, com ids e datas; resumo da
conferência, com a dose das 23h30 no dia 30; 16 recusas estritas sem gravar nada; as outras áreas e as áreas ligadas não mudam; ids de outro usuário trocados
e o conteúdo igual; arquivo vazio apaga só a Saúde do usuário); `tests/unit/full-backup-format.test.ts`, `backup-summary.test.ts` e `import-history.test.ts`
com a Saúde; `tests/e2e/backup.spec.ts` inclui a Saúde na importação do arquivo completo numa conta nova.

**Fase 3:** `pnpm check` limpo; `tests/e2e/health.spec.ts` (10 cenários: menu, registro em dois toques com a dose padrão, motivo e hora anterior,
corrigir e apagar com confirmação, Ajustes com unidade travada e arquivar, excluir sem doses, nome repetido, dois remédios e período
"Ano todo", largura no celular) em Chrome desktop, Android e iPhone/WebKit no `saude-teste`: todos aprovados. Capturas conferidas no
computador (1360 px) e no iPhone 15: estado vazio, tela cheia com 51 doses de demonstração, diálogo de registro (com "Alterar data e hora"
aberto) e Ajustes. Os dados de demonstração (Alprazolam (demo), no schema `teste`) ficam lá para o usuário ver em `saude-teste`.

**Fase 2:** `pnpm check` limpo; 367 testes unitários (16 novos em `tests/unit/health-domain.test.ts`: dose, fuso de São Paulo,
horário de verão antigo, `parseTakenAt`, resumo e histórico); `tests/integration/health.test.ts` no schema `teste` (11 testes:
sem concessão nada grava; nome único sem caixa e acento; idempotência pelo id da dose; dose padrão; futuro, arquivado e lote
atômico; mês de São Paulo com a dose das 23h30 do dia 30; escopo por usuário em leitura, gravação e correção; chave composta e CHECKs
no banco; unidade travada; excluir só sem doses); `tests/integration/area-access.test.ts` (4) e `mcp.test.ts` (16) seguem verdes.

**Fase 1:** `pnpm lint` e `pnpm typecheck` sem erros; `tests/unit/areas.test.ts` (10 testes, 2 novos: a área só aparece com `HEALTH` e a
concessão de Saúde não abre as demais); e2e `tests/e2e/health.spec.ts` (a barra mostra Saúde › Remédios e a tela abre) em Chrome
desktop e Android no `saude-teste`; `GET /remedios` responde 404 sem a concessão e 200 com ela (conferido no schema `teste`, com a
concessão revogada e devolvida); captura da barra conferida. Não rodado: iPhone/WebKit (a tela ainda só tem o cabeçalho).

(A preencher a cada fase.) Ao fim: `pnpm check`; testes unitários, de integração (schema `teste`, nunca os dados reais) e e2e da
Saúde; telas conferidas no navegador (computador e celular); `pnpm build` se a navegação ou a rota mudarem de forma que o build
precise provar; revisão independente somente leitura. O que não puder ser verificado (produção, concessão real, o Claude real
lançando doses) fica dito aqui.
