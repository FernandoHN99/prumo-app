# 111 — MCP com escrita (o Claude lança e altera dados do app)

Estado: **no ar na produção desde 2026-11-11** (PR #5 (repositório anterior, privado), merge `7bbd88f`,
deploy `<id-do-deploy>`, sem migração; ver [Produção](../context/production.md)). As três fases
(Investimentos, Gastos familiares e Recebimentos com horas extras, no total 27 ferramentas de escrita) foram conferidas no
schema de teste antes: a revisão independente (Codex) rodou em 2026-11-11 e seus 3 achados foram corrigidos, e o build de
produção e os e2e (desktop, Android e iPhone) passaram (ver "Verificação"). Falta o teste do usuário com o Claude real. Para
retomar, ver "Como retomar" no fim do Plano.
Origem: pedido do usuário em 2026-11-11: "modificar o MCP [...] não ser somente de leitura e sim de escrita, para tudo,
de modo que, se eu mandar novos investimentos, ele consiga realizar as operações, gastos, holerites enfim tudo! Qual o
tamanho do impacto? Até então o MCP está 100% funcional". Continua a [spec 109](109-mcp-read-only.md), que a spec 111
altera (o servidor deixa de ser "somente leitura"; a 109 fica como histórico do que foi publicado).
Objetivo: o usuário conversa com o Claude ("lance este aporte", "registre estes gastos", "lance o holerite de
novembro") e o Claude faz a operação com as mesmas regras e validações das telas, na conta de quem autorizou.

## Fatos observados

- **A camada de escrita já é reutilizável.** `application/*-editing.ts` (Investimentos, Gastos, Recebimentos, horas
  extras, metas) só usa `currentUserId()`, `getUserDb()`, `getFamilyDb()` e `getIncomeContext()`: todos respeitam
  `runAsUser`, conferem a concessão da área (`assertModuleAccess`) e o dono (`scopedPrisma`). Nada ali lê cookie ou
  `headers()`. O que as Server Actions acrescentam é só: sessão, esquema `zod`, `revalidatePath` e mensagem.
- **Superfície a expor**: 31 ações exportadas em `src/app/actions/` (`edit-month` 13, `family-expenses` 10,
  `income` 3, `overtime` 4, `target-plan` 1) + `verificar_ticker` da inclusão de ativo. Sem as de desfazer (ver abaixo)
  e com a virada de mês e o início da carteira juntos (`confirmMonthRolloverAction` e `startPortfolioAction` chamam
  a mesma função), são **27 ferramentas de escrita** (Investimentos 13, Gastos 9, Recebimentos e horas extras 5).
- **Os esquemas `zod` são privados** de arquivos `"use server"` (só exportam funções assíncronas). Para o MCP validar
  igual à tela, os esquemas vão para módulos de entrada compartilhados e as ações passam a importá-los.
- **`z.toJSONSchema` falha com `transform`** (`amount`, `netAmount`...: "Transforms cannot be represented in JSON
  Schema", conferido na zod 4.6.5). O catálogo das ferramentas precisa de `{ io: "input" }`.
- **O escopo já é texto no banco** (`mcp_connections.scope`, `mcp_authorization_codes.scope`): não há migração. O
  código fixa um escopo só (`READ_SCOPE` em `domain/tokens.ts`; `resolveScope` recusa outro; `tools/list` marca
  `readOnlyHint: true`; as instruções do servidor e a tela `/autorizar` dizem "somente leitura").
- **Os tokens de "desfazer" do app são memória da instância** (`globalThis` Map em `month-editing.ts`,
  `income-editing.ts`, `family-editing.ts`): valem para o toast logo depois da ação, mas **não atravessam chamadas
  MCP sem estado** na Vercel (a próxima chamada pode cair em outra instância). Por isso o MCP não oferece `desfazer`
  (decisão abaixo).
- Idempotência existe só em parte: Gastos e Recebimentos recebem `requestId`; a inclusão de posição e as movimentações
  não têm chave. Um cliente MCP que repete a chamada pode duplicar um aporte.
- O backup não muda: nenhuma tabela nova de dados (ver Modelo de dados).

## Decisões

Tomadas pelo usuário em 2026-11-11 (todas pela opção recomendada):

- **Dois escopos, escolhidos na tela de autorização.** `leitura` (como hoje) e `escrita` (inclui a leitura: para
  escrever o Claude precisa ler); o valor guardado é `leitura` ou `leitura escrita`. A tela `/autorizar` mostra a
  caixa "Permitir que o Claude também altere meus dados" conforme o que o cliente pediu: **pediu `escrita`** → caixa
  marcada; **não mandou `scope`** (deixou ao servidor) → a escrita é oferecida, caixa **desmarcada**; **pediu só
  `leitura`** → sem caixa ("Somente leitura"). O usuário decide sempre e a tela nunca amplia o que o cliente pediu. O
  escopo fica na **conexão** e a renovação o mantém; **conexões existentes continuam só de leitura** até reautorizar.
  O desafio `WWW-Authenticate` e os metadados anunciam `leitura escrita`, para o Claude Code pedir os dois. Em
  Configuração cada conexão mostra "Só leitura" ou "Leitura e escrita". Revogar ("Desconectar") e a troca de senha
  seguem iguais.
- **O escopo é conferido no servidor a cada chamada**, não só escondido na lista: `tools/call` de escrita com conexão de
  leitura responde erro de permissão. `tools/list` só mostra as de escrita para quem tem `escrita`. As anotações MCP
  deixam de ser fixas: leitura `readOnlyHint: true`; escrita `readOnlyHint: false`; destrutivas `destructiveHint: true`.
- **Duas etapas no que apaga ou é difícil de desfazer.** Sem o campo `confirmacao`, a ferramenta **não grava**: devolve o
  que seria afetado e um `codigo_de_confirmacao`; com o código e os mesmos argumentos, executa. O código é assinado
  (HMAC, como o comprovante de ticker), sem estado: amarra usuário, ferramenta e argumentos canônicos, vale 10 minutos
  e muda se qualquer argumento mudar (sem estado, o mesmo código vale de novo dentro dos 10 minutos: as operações são
  idempotentes ou falham na repetição). Destrutivas: remover posição, liquidar posição, apagar movimentação, fechar mês
  (`definir_mes_aberto` com `open=false`; abrir é direto), apagar lançamentos (Gastos), excluir contato, apagar mês de
  Recebimentos e de horas extras. As instruções do servidor
  mandam o Claude mostrar o resumo ao usuário e esperar o "sim" antes de repetir com o código.
- **Sem `desfazer` no MCP.** Cada gravação devolve os identificadores e o **antes e depois** do que mudou, para o Claude
  reverter pela operação inversa. Persistir o desfazer (tabela + backup) fica fora desta spec.
- **Fora do "tudo", por segurança e custo**: concessões de acesso, usuários, senhas, conexões do MCP, importar backup,
  atualizar cotações em lote (job agendado) e ler PDF de holerite com o Gemini (pago; o Claude lê o PDF e envia os
  campos). Ativo novo com ticker usa a mesma checagem de provedor da tela (`verificar_ticker`, com o comprovante
  assinado; fica sob o escopo `escrita` por gastar a cota dos provedores) ou preço manual.
- **Entrega por fases, numa spec** (Plano). Cada fase é verificada no schema de teste e termina com o registro do que
  foi feito e de como retomar.

Decisões técnicas (reversíveis, do agente):

- **Uma ferramenta por operação do app**, nomes em português sem acento, argumentos em português, valores como texto
  (dinheiro decimal em reais, datas ISO), como as de leitura. As ferramentas de escrita só chamam funções da camada
  `application/` (nunca `prisma.*.create/update/delete` direto): o teste que hoje exige "só leituras" passa a exigir
  que escritas só existam por essa camada.
- **Mesmas regras da tela**: mês fechado não edita, soma dos rateios, classificação fixa, vencimento, duplicados,
  concessão por área. O servidor não ganha regra nova; o MCP herda as do app.
- **Esquemas de entrada compartilhados** em `src/modules/<área>/application/*-input.ts`; as ações e as ferramentas
  importam o mesmo esquema (um só lugar para validar).
- **Auditoria**: uma linha de log por chamada de escrita (`mcp`, conexão, ferramenta, resultado, linhas afetadas, se
  foi a etapa de confirmação), sem valores. Sem tabela nova.
- **Repetição de chamada**: Gastos e Recebimentos reaproveitam o `requestId` (o Claude gera um UUID por pedido). Na
  inclusão de posição e nas movimentações, a descrição da ferramenta manda conferir com `consultar_tabela` antes de
  repetir; chave de idempotência para elas fica como Risco aceito (ver abaixo) até a produção mostrar necessidade.
- `revalidatePath` das telas dentro de cada ferramenta de escrita, como a ação equivalente, para o app aberto
  refletir a mudança.
- **Dev e produção**: o mesmo código; publicar na produção (commit, `main`) depende de aprovação do usuário. Não há
  migração.

## Impacto (resposta à pergunta do usuário)

Grande em segurança e em volume, pequeno em arquitetura e em dados:

| Dimensão | Tamanho | Por quê |
|---|---|---|
| Modelo de dados e backup | **nenhum** | `scope` já é texto; sem tabela nova; o formato do backup não muda |
| Regras de negócio | **baixo** | já existem e funcionam sob `runAsUser`; o MCP só chama |
| Base do MCP (escopo, consentimento, confirmação, auditoria) | **médio** | `tokens.ts`, `oauth.ts`, `/autorizar`, `server.ts`, `tools.ts`, metadados; 2 a 3 arquivos novos |
| Refatoração dos esquemas | **médio** | 4 arquivos de ação (~1.100 linhas) ganham módulos de entrada; comportamento igual, protegido pelos testes atuais |
| Ferramentas de escrita | **grande** | 27 ferramentas (Investimentos 13, Gastos 9, Recebimentos e horas extras 5) |
| Testes | **grande** | um cenário de integração por ferramenta, mais escopo, isolamento, concessão, mês fechado, duas etapas e e2e do consentimento |
| Risco | **alto** | hoje um token vazado só lê; com escrita, altera dinheiro (mitigado: escopo opt-in, 1 hora de acesso, duas etapas, revogação, auditoria) |

O que **não** quebra: o MCP atual (as 5 ferramentas de leitura e as conexões existentes) segue igual; as telas e as
Server Actions mantêm o comportamento.

## Fora do escopo

- Qualquer coisa da lista "fora do 'tudo'" acima; o desfazer persistente; a idempotência por chave nas movimentações;
  limite de taxa por conexão (revisar com o uso).
- Visão ou escrita em dados de outros usuários.
- Ferramentas que a tela não tem (por exemplo, editar a quantidade de uma posição direto: a tela edita só atributos;
  quantidade e saldo mudam por movimentação).

## Plano

**Fase 1 — base e Investimentos: feita em 2026-11-11.**
1. [x] Regras puras com testes antes do código: escopos e código de confirmação assinado
   (`domain/tokens.ts`, `domain/confirmation.ts`; `tests/unit/mcp-write-scope.test.ts`).
2. [x] Escopo no OAuth (`resolveScope`, `grantedScope`, `scopeAllows`; pedido, código, troca e renovação), `scopes_supported`,
   caixa na tela `/autorizar`, selo de permissão por conexão em Configuração.
3. [x] Esquemas de Investimentos e metas em `src/modules/portfolio/application/edit-input.ts`; `edit-month.ts` e
   `target-plan.ts` (ações) importam deles, sem mudar o comportamento.
4. [x] Registro por escopo (`registry.ts`, `tool-kit.ts`): `tools/list` e `tools/call` conferem `escrita`; anotações
   MCP por ferramenta; duas etapas com código assinado; log de auditoria (`acesso`, `etapa`, `erro`) sem valores;
   instruções do servidor por escopo; `z.toJSONSchema(..., { io: "input" })`.
5. [x] 13 ferramentas de Investimentos (`write-tools-investments.ts`): `incluir_posicao`, `editar_posicao`,
   `remover_posicao`*, `salvar_cotacoes_manuais`, `definir_mes_aberto` (fechar*), `criar_competencia_a_partir_da_anterior`,
   `virar_mes`, `registrar_movimentacao`, `corrigir_movimentacao`, `apagar_movimentacao`*, `liquidar_posicao`*,
   `salvar_metas_alocacao`, `verificar_ticker` (*: duas etapas). Cada gravação devolve `mudancas` (antes/depois,
   `change-report.ts`).
6. [x] Integração (`tests/integration/mcp-write.test.ts`) e e2e do consentimento; `pnpm check`.
   [x] Revisão independente (Codex): feita ao fim da fase 3, sobre o diff das fases 2 e 3; o código da fase 1 (já
   commitado) entrou só como contexto, e as peças dele que as fases novas reusam (`write-kit.ts`, `tool-kit.ts`, código de
   confirmação) foram lidas, mas a fase 1 não teve uma revisão à parte.

**Fase 2 — Gastos familiares: feita em 2026-11-11.**
1. [x] Esquemas de `src/app/actions/family-expenses.ts` movidos para `src/modules/family-expenses/application/family-input.ts`
   (como a fase 1 fez com Investimentos); a ação importa de lá, sem mudar comportamento.
2. [x] `write-tools-family.ts` com 9 ferramentas, cada uma chamando a função de `family-editing.ts` que a ação da tela
   chama: `criar_lancamento_familia` (usa o `requestId`; o Claude gera um UUID por pedido; repetir o mesmo não duplica),
   `editar_lancamento_familia`, `editar_serie_familia`, `apagar_lancamentos_familia`* (por `ids` ou por `seriesId`; este
   apaga só os pendentes), `quitar_lancamentos_familia`, `reabrir_lancamento_familia`, `criar_contato_familia`,
   `renomear_contato_familia`, `excluir_contato_familia`* (*: `destructive`, `preview` + código de confirmação). Sem
   `desfazer`: cada gravação devolve `mudancas` (`lancamentos`, `series`, `pessoas`, antes/depois).
3. [x] `change-report.ts`: `snapshotFamilyEntries`, `snapshotFamilySeries` (só o que a operação toca: ids pedidos, a série
   ou o `requestId`) e `snapshotFamilyContacts` (lista inteira); `limitChanges` (ver decisão abaixo). `registry.ts`
   registra as ferramentas; `write-kit.ts` ganhou `FamilyEditError` em `RULE_ERRORS` e `FAMILY_SCREENS`
   (`revalidatePath("/gastos-familiares")`); `server.ts` ganhou a regra de Gastos nas instruções do servidor.
4. [x] Integração `tests/integration/mcp-write-family.test.ts` (11 cenários; 13 depois da revisão do Codex da fase 3) e ajuste de `tests/integration/mcp-write.test.ts`
   (nomes em `tools/list` e destrutivas); `tests/unit/mcp-catalog-query.test.ts` inclui `write-tools-family.ts` na regra
   "sem escrita direta no banco"; `tests/unit/mcp-change-report.test.ts` cobre `diffRows` e `limitChanges`.

Decisões técnicas da fase 2 (do agente, reversíveis):
- **A concessão `FAMILY_EXPENSES` é conferida por `getFamilyDb` em toda chamada**, inclusive na primeira etapa das
  destrutivas (que lê pelo mesmo cliente da área, dentro de `asOwner`) e na segunda (uma concessão retirada entre as duas
  etapas barra a execução, mesmo com código válido). `tools/list` mostra as ferramentas de Gastos a qualquer conexão
  `escrita`; sem a concessão, a chamada responde "Área não disponível para este usuário." e nada é lido nem gravado.
- **Retratos do antes e depois por escopo**, não do livro inteiro: duas leituras pequenas por gravação (lançamentos e
  séries do escopo) mais a lista de pessoas.
- **`limitChanges`**: cada lista do `mudancas` é cortada em 100 linhas com `omitidas` avisando o resto. Sem isso, um lote
  de até 1000 lançamentos (ou uma série de 120) estouraria o limite de 200.000 caracteres da resposta e o Claude leria um
  erro de "resposta grande demais" depois de a gravação já ter sido feita. A contagem `rows` do log continua a real.
- **`apagar_lancamentos_familia` aceita `ids` ou `seriesId`** (um só): o esquema é um objeto com os dois opcionais e
  `refine`, para o `inputSchema` do MCP continuar `type: "object"` (a ação da tela usa a união de `family-input.ts`).
  A primeira etapa mostra quantidade, totais (a receber e a pagar) e até 50 lançamentos; em `seriesId`, também quantos
  acertados ficam. `excluir_contato_familia` já recusa na primeira etapa uma pessoa com lançamentos ou séries.
- O `undoToken` das funções de `family-editing.ts` não sai pelo MCP (o retrato fica só em memória da instância).

**Fase 3 — Recebimentos e horas extras: feita em 2026-11-11.**
1. [x] Esquemas das ações movidos para módulos de entrada, como nas fases anteriores: `income-input.ts` (mês de
   Recebimentos, de `src/app/actions/income.ts`; também a função `toIncomeMonthInput`, que monta a gravação a partir do
   conteúdo validado e passou a ser usada pela ação e pelo MCP) e `overtime-input.ts` (horas extras e regras, de
   `src/app/actions/overtime.ts`), ambos em `src/modules/income/application/`. Dois arquivos, e não um, porque são duas
   telas; as ações importam de lá, sem mudar comportamento.
2. [x] `write-tools-income.ts` com 5 ferramentas, cada uma chamando a função de `income-editing.ts` ou
   `overtime-editing.ts` que a ação da tela chama: `salvar_mes_recebimento` (lança com `requestId` ou edita com `id`:
   holerites, entradas, saídas do mês e, opcional, as horas extras que o recebimento pagou; **sem anexos nem leitura de
   PDF**), `apagar_mes_recebimento`*, `salvar_hora_extra` (declara ou corrige o mês de trabalho; sem folha `.xlsx`, sem
   tipo de dia e sem pagamento), `apagar_horas_extras_mes`*, `salvar_regras_horas_extras` (*: `destructive`, `preview` +
   código de confirmação). Sem `desfazer`: cada gravação devolve `mudancas` (antes/depois).
3. [x] `change-report.ts`: retratos do mês de Recebimentos, holerites, entradas, PDFs (só nome e tamanho), transcrição das
   horas, pagamentos de horas extras, meses e dias de horas extras e regras; `write-kit.ts` ganhou `IncomeEditError` em
   `RULE_ERRORS` e `INCOME_SCREENS` (revalida `/recebimentos`, `/recebimentos/horas-extras` e `/previdencia`); `registry.ts`
   registra as ferramentas; `server.ts` ganhou a regra de Recebimentos nas instruções do servidor.
4. [x] Integração `tests/integration/mcp-write-income.test.ts` (11 cenários); `mcp-write.test.ts` e
   `mcp-catalog-query.test.ts` atualizados.
5. [x] Revisão independente (Codex) do diff das fases 2 e 3 (a fase 1, commitada, entrou como contexto): rodada em 2026-11-11;
   3 achados, todos confirmados no código e corrigidos com teste de regressão (ver "Verificação").

Decisões do usuário sobre a fase 3 (2026-11-11, "ok" nas duas, ou seja, ficam como estão):
- apagar um mês de Recebimentos pelo MCP **continua permitido com PDF anexado**: a primeira etapa lista os PDFs e avisa que
  saem do armazenamento sem volta, e a segunda os apaga (não se recusa o mês com PDF);
- editar um mês pelo MCP **troca a lista inteira** de holerites e de entradas, como a tela (a descrição manda ler antes e
  reenviar tudo).

Decisões técnicas da fase 3 (do agente, reversíveis):
- **A concessão `INCOME` é conferida por `getIncomeDb` em toda chamada**, como em Gastos: na primeira etapa das
  destrutivas, na segunda (mesmo com código válido, se a concessão foi retirada entre as duas) e nas gravações.
- **Anexos em PDF ficam de fora, como a spec pedia, e editar um mês pelo MCP não os toca** (a ferramenta não envia
  `documentIds` nem `removeDocumentIds`). **Mas apagar o mês apaga os PDFs dele do armazenamento, e isso não volta**
  (é o que a tela faz; o desfazer da tela também não os devolve). Por isso a primeira etapa de `apagar_mes_recebimento`
  lista os PDFs (nome e tamanho; nunca o caminho, o hash ou a chave) e traz um aviso explícito, e a resposta informa
  quantos foram apagados. O usuário aprovou assim (ver acima).
- **`salvar_mes_recebimento` aceita `id` (editar) ou `requestId` (lançar), um só dos dois** (objeto com os dois
  opcionais e `refine`, para o `inputSchema` ficar `type: "object"`; a ação da tela usa a união). Editar **troca a lista
  inteira** de holerites e de entradas, como a tela: o que não vier é removido (a descrição da ferramenta manda ler o mês
  antes e reenviar tudo). `overtime` omitido ou `null` deixa as horas pagas como estão. Mudar a competência leva junto as
  horas pagas, como na tela.
- **`salvar_hora_extra` não expõe `attached`, `dayTypes` nem `payments`**: sem folha `.xlsx` pelo MCP, o tipo dos dias
  não se muda, e o pagamento é do recebimento (spec 105). Um mês já declarado só se corrige pelo `id`.
- **Os campos `hourRecords` de `overtime` seguem o formato da tela** (`hours` em centésimos de hora e `amountCents` em
  centavos, inteiros); a descrição da ferramenta explica. As demais horas e o dinheiro são texto.
- **O "antes e depois" não mostra ruído de regravação.** A edição do mês e as regras são regravadas inteiras pelo app
  (ids novos a cada gravação). Os retratos de holerites, entradas e regras não levam o `id` e são chaveados por assinatura
  (tipo, nome, empresa, período; competência de vigência nas regras): só o que mudou de verdade vira "alterada",
  "incluída" ou "removida".
- **Exclusões em Gastos são limitadas a 100 lançamentos por chamada** (`MAX_RECEIPT_ROWS`), conferido na primeira etapa e de
  novo na segunda: como não há desfazer pelo MCP, o "antes" do recibo é o que o Claude tem para refazer, e `limitChanges`
  corta cada lista em 100 linhas. Acima disso a ferramenta recusa antes de gravar e manda apagar em lotes por `ids`
  (achado da revisão do Codex).
- **Declarar horas extras com um `requestId` que já é de um mês é repetição** (`repetido: true`, nada é regravado): a
  função da tela trata "mesmo id" como atualização (a folha anexada depende disso), e uma repetição atrasada desfaria uma
  correção feita depois pelo id. A guarda fica na ferramenta, não na função da tela (achado da revisão do Codex).
- `salvar_regras_horas_extras` substitui a lista inteira e recalcula os meses importados; a resposta traz
  `mesesRecalculados` e o `mudancas.meses` mostra o efeito.

**Como retomar.** Os pontos de extensão são `write-kit.ts` (`asOwner`, `withChanges`, `writeOutput`, `refreshScreens`),
`change-report.ts` (um `snapshot*` por área; o diff é genérico), `tool-kit.ts` (`ToolDefinition` com `access`,
`destructive`, `requiresConfirmation`, `preview`; `confirmationField` para o campo `confirmacao`) e `registry.ts`.
Modelos a copiar: `write-tools-investments.ts` (área aberta a todos) e `write-tools-family.ts` (área com concessão: lê
e grava por `getFamilyDb` dentro de `asOwner`) e `write-tools-income.ts` (idem com `getIncomeDb`, preview que lê pelo
mesmo cliente e retratos por escopo). Falta só o teste do usuário com o Claude real. Comandos:
`pnpm exec tsx --test tests/unit/mcp-*.test.ts`;
`DATABASE_URL="$(pnpm --silent db:test-schema url teste)" pnpm exec tsx --test tests/integration/mcp-write*.test.ts
tests/integration/mcp.test.ts`; e2e em `mcp-teste` (porta 3140, ver o cabeçalho de `tests/e2e/mcp-connect.spec.ts`).
O registro de clientes OAuth tem limite de 20 novos por hora: nas suítes, reaproveite o mesmo nome de cliente.

## Critérios de aceite

- Conexão nova com `escrita` altera os dados do dono pelas ferramentas; conexão de leitura (inclusive as existentes) é
  recusada com erro claro e nada muda; `tools/list` reflete o escopo.
- Cada ferramenta valida igual à tela (mesmo esquema), respeita mês fechado e a concessão da área, e só alcança a conta
  do dono.
- Nenhuma ferramenta destrutiva executa sem o código de confirmação; o código não serve para outros argumentos, outra
  ferramenta, outro usuário nem depois de expirar.
- Nenhuma ferramenta devolve segredo, token, senha, `storageKey` ou dado de outro usuário; nenhuma grava fora da camada
  `application/`.
- O backup e a leitura do MCP atual seguem como estão.

## Riscos aceitos

- **Injeção por dados**: uma descrição de lançamento escrita por terceiros pode trazer instruções para o Claude. As
  duas etapas nas destrutivas, o escopo opt-in e a confirmação de ferramenta do próprio cliente reduzem; não eliminam.
- Repetição de chamada em Investimentos pode duplicar um aporte (sem chave de idempotência); o antes/depois e a
  consulta mostram o que ficou.
- `verificar_ticker` consome a cota dos provedores (Alpha Vantage: 25 por dia); usa o mesmo cache de um minuto da tela.
- Sem desfazer persistente: reverter é pela operação inversa (ou, em último caso, pelo snapshot do Neon).

## Pendências do usuário

- Para usar no `pnpm dev` (porta 3000): nada a migrar nem a gerar (sem mudança no Prisma); o hot reload basta.
  **Reautorizar o Claude com escrita**: as conexões atuais seguem só de leitura. No Claude Code: `/mcp`, escolher
  `portfolio-dev` e reconectar; no navegador, marcar "Permitir que o Claude também altere meus dados". Gastos
  familiares e Recebimentos só funcionam para a conta que tem a concessão da área.
- **Testar com o Claude real**, de preferência primeiro lendo (`consultar_tabela`) e gravando algo pequeno e reversível:
  um lançamento de Gastos, um mês de Recebimentos de teste e uma declaração de horas extras; conferir as telas
  (`/gastos-familiares`, `/recebimentos`, `/recebimentos/horas-extras`, `/previdencia`) e a resposta `mudancas`.
- Na produção, as conexões MCP que já existem seguem só de leitura: reautorize com a caixa de escrita marcada (`/mcp`, servidor
  `portfolio`) para usar a escrita lá. Commit e publicação foram aprovados e feitos em 2026-11-11 ("siga [...] depois já faça o
  commit, merge p main, deixe a dev atualizada, build e deploy"); sem migração.

## Verificação

Fase 3, em 2026-11-11, sobre o schema de teste `teste` e o servidor `mcp-teste` (porta 3140); nenhum dado real foi lido
ou alterado, os PDFs dos testes ficaram numa pasta temporária (`DOCUMENT_STORAGE_DIR`) e o `pnpm dev` da porta 3000 não
foi tocado:

- `pnpm check` limpo (eslint + tsc); 26 testes unitários de MCP passando;
- integração: `mcp-write-income.test.ts` (11 cenários) + `mcp-write-family.test.ts` (13) + `mcp-write.test.ts` (10) +
  `mcp.test.ts` (16), 50 testes, todos passando. A suíte de Recebimentos cobre: `tools/list` só para `escrita` (anotações, `type: "object"`,
  `confirmacao` só nas duas destrutivas, **sem** `documentIds`/`removeDocumentIds` no mês nem `attached`/`dayTypes`/
  `payments` nas horas extras); conexão só de leitura recusada mesmo pelo nome; lançar com saída negativa e vazia, repetir
  o `requestId` sem duplicar, mês único (manda editar pelo id), recusas da tela (holerite Outro sem nome, período fora do
  mês, entrada Outro sem nome, líquido negativo, bruto zero, texto numa saída, `id` e `requestId` juntos ou nenhum),
  editar trocando as listas inteiras; declarar horas extras, corrigir pelo id e recusar duplicado, compensadas acima do
  total, período de mais de 45 dias, período que não termina no mês e horas inválidas; o recebimento pagando horas só de
  mês declarado (e não de mês posterior), a distribuição trocando inteira e `overtime` omitido deixando como está, sem
  ruído no antes e depois; duas etapas ao apagar o mês de Recebimentos com um PDF de verdade (o resumo o lista sem caminho
  nem hash, editar o mês não o toca, o código de outro mês, outra ferramenta, outro usuário, adulterado ou inventado é
  recusado, e na segunda etapa o arquivo sai do armazenamento); duas etapas ao apagar horas extras (dias e pagamentos
  saem junto); regras substituindo a lista (duplicada, limite, jornada, adicional e competência inválidos recusados);
  **usuário sem a concessão recusado nas 5 ferramentas, inclusive a primeira etapa e a segunda com código válido**;
  isolamento (outra conta com a área não edita, apaga nem paga horas de nada da Alice, não reusa ids alheios e as regras
  dela ficam); log de auditoria sem valores nem nomes;
- e2e `mcp-connect.spec.ts` em `desktop-chrome` (6 cenários passando; a rota do Next compila com todos os módulos
  novos e o log do servidor ficou sem erros).

Validação final, ainda em 2026-11-11, antes de publicar (schema `teste`, servidor `mcp-teste`; nada real foi lido ou gravado, e a
conexão `portfolio-dev` do usuário não foi usada para gravar: dados reais não se testam):
- **build de produção** (`PRUMO_TEST_DIST_DIR=.next-mcp-build pnpm build`) passou, com todas as rotas e as Server Actions
  que agora importam os módulos `*-input.ts`;
- **e2e novo** `tests/e2e/mcp-write-areas.spec.ts` (helpers compartilhados em `tests/e2e/support/mcp.ts`): consentimento com
  a caixa de escrita marcada e as áreas da conta listadas, token, as 27 ferramentas de escrita em `tools/list`, e então, pela
  rota real do Next: criar um lançamento de Gastos (aparece na tela com pessoa e valor), apagar em duas etapas (a primeira
  não muda a tela, a segunda tira o lançamento), declarar horas extras e lançar um mês de Recebimentos que paga horas
  (a tela de Recebimentos mostra entradas R$ 5.916,44 = líquido + VA/VR, saídas R$ 1.261,50 com o estorno, bruto R$ 7.395,00;
  a de Horas extras mostra 19,5 h declaradas, 8 h pagas no holerite do mês seguinte e "pago em parte"; a Previdência abre) e
  a leitura do próprio Claude vendo o que gravou. As capturas conferidas a olho;
- **e2e do MCP em desktop-chrome, mobile-chrome e mobile-safari** (`mcp-connect` + `mcp-write-areas`, 1 worker): 20 passaram e
  1 foi pulado de propósito (a largura da Configuração só se confere no desktop e no iPhone). O `mcp-connect` tinha um flake
  no WebKit (a navegação pós-login interrompia o `goto` seguinte); o cenário agora espera a rede assentar e passou 6 de 6;
- a instância `pnpm dev` (porta 3000) responde 401 sem token com `scope="leitura escrita"` no desafio e `scopes_supported`
  `leitura` e `escrita` nos metadados, ou seja, está com o código novo; as ferramentas em si só se veem com a sua conexão.

Revisão independente (Codex), `adversarial-review` somente leitura em 2026-11-11, sobre uma cópia descartável com o diff
das fases 2 e 3 (e o código commitado como base) (sem `.env`, backups, anexos nem dados pessoais): veredito "needs-attention", 3 achados, todos reais:
1. **(alto) Repetir a criação de um mês de horas extras depois de uma correção feita pelo id a desfazia**: a função da
   tela trata `id == requestId` como atualização. Corrigido na ferramenta (`salvar_hora_extra` devolve `repetido: true` sem
   regravar); teste de regressão em `mcp-write-income.test.ts`.
2. **(médio) O recibo de uma exclusão grande perdia o "antes" das linhas além das 100 primeiras**: sem desfazer, o
   recibo é a única forma de refazer. Corrigido recusando, antes de gravar, exclusões de mais de 100 lançamentos (na
   primeira e na segunda etapa); teste em `mcp-write-family.test.ts`.
3. **(médio) Apagar uma parcela de uma série que continua dava a série como removida** no recibo. Corrigido fixando as
   séries do escopo antes de gravar (`resolveFamilySeries`); teste em `mcp-write-family.test.ts`.
Sem achados de acesso, isolamento entre contas, vazamento nos logs ou nas respostas, nem de divergência da tela depois da
mudança dos esquemas. O Codex não rodou os testes de integração; depois das correções rodaram aqui (50 passando).

Não verificado na fase 3: o fluxo com o Claude Code/claude.ai reais (precisa da sua sessão e escreve em dados reais, o que o
projeto não testa), a produção e o desempenho com meses muito carregados. O `pg` mostra o aviso de depreciação ("client.query() when the client
is already executing a query") ao editar um mês: vem de uma consulta paralela dentro da transação em
`updateIncomeMonth`, que já existia, e não foi alterada.

Fase 2, em 2026-11-11, sobre o schema de teste `teste` (nenhum dado real lido ou alterado; o `pnpm dev` da porta 3000 não
foi tocado):

- `pnpm check` limpo (eslint + tsc); 26 testes unitários de MCP passando (inclui a regra "sem escrita direta no banco"
  com `write-tools-family.ts` e `mcp-change-report.test.ts`);
- integração: `mcp-write-family.test.ts` (11 cenários na época, 13 hoje) + `mcp-write.test.ts` + `mcp.test.ts`, 37 testes na época, todos passando.
  A suíte de Gastos cobre: `tools/list` só para `escrita` (anotações, esquema `type: "object"`, `confirmacao` só nas duas
  destrutivas); conexão só de leitura recusada mesmo pelo nome; criar (pessoa nova), repetir o `requestId` sem duplicar,
  entradas inválidas (valor negativo/zero/texto, competência, descrição vazia) recusadas, editar, série de 3 parcelas
  com as competências certas, acertar em lote atômico, editar a série preservando o acertado e recusando mover o mês
  inicial, reabrir; pessoa (nome sem duplicar, renomear com nome único); duas etapas ao apagar (a primeira não grava;
  código de outros argumentos, de outra ferramenta, de outro usuário, adulterado e inventado recusados; pedido sem
  `ids`/`seriesId` ou com os dois, e id inexistente, recusados); apagar a série só nos pendentes e a série sumindo quando
  esvazia; excluir pessoa (recusada com lançamentos, duas etapas, código de outra pessoa/usuário recusado); **usuário
  sem a concessão recusado em todas as 9 ferramentas, inclusive a primeira etapa e a segunda com código válido**;
  isolamento (outra conta com a área não altera, apaga, renomeia nem reusa o id de nada da Alice e nada vaza no erro);
  série de 120 gravada inteira com o `mudancas` cortado em 100 linhas e `omitidas`; log de auditoria sem valores nem
  nomes.

Não verificado na fase 2: o e2e `mcp-connect.spec.ts` (a fase 2 não mexe na autorização nem na tela; o teste só confere
nomes por `arrayContaining`), o e2e de Gastos familiares (`E2E_FAMILY_WRITES=1`) e o clique nas telas depois de uma
gravação pelo MCP; o fluxo com o Claude Code/claude.ai reais; a produção. A revisão independente (Codex) foi feita depois, sobre as fases 2 e 3 (ver a Verificação da fase 3).

Fase 1, em 2026-11-11, sobre o schema de teste `teste` e o servidor `mcp-teste` (porta 3140); nenhum dado real foi lido
ou alterado, e o `pnpm dev` da porta 3000 não foi tocado:

- `pnpm check` limpo; 237 testes unitários passando (24 de MCP: escopos, código de confirmação, protocolo, catálogo e a
  regra "sem escrita direta no banco" estendida aos arquivos novos);
- integração: `tests/integration/mcp-write.test.ts` (10 cenários: escopo na autorização e na renovação; `tools/list` por
  escopo, anotações e esquema JSON de todas as ferramentas; conexão só de leitura recusada mesmo pelo nome; incluir,
  movimentar e corrigir com o antes e o depois; log de auditoria sem valores; duas etapas com código de outros
  argumentos, de outra ferramenta, de outro usuário, adulterado e inventado; fechar/abrir competência e mês fechado
  recusando edição; isolamento entre contas; remover posição; virar mês) e os 16 de `mcp.test.ts`, todos passando;
- e2e `tests/e2e/mcp-connect.spec.ts` em `desktop-chrome`, `mobile-chrome` e `mobile-safari` (o cenário novo cobre a
  caixa de escrita marcada/desmarcada/ausente, o escopo do token, a lista de ferramentas, uma gravação de verdade pela
  rota do Next e o selo de permissão em Configuração);
- visual: a tela `/autorizar` com a caixa de escrita conferida no iPhone (captura do Playwright), nos tokens do app.

Não verificado: o fluxo com o Claude Code/claude.ai reais (precisa da sua sessão); a produção; o desempenho das
ferramentas com uma carteira grande (o "antes e depois" lê a competência inteira antes e depois de cada gravação);
a revisão independente (Codex) cobriu depois só o diff das fases 2 e 3 (ver a Verificação da fase 3).

Observação fora desta spec: o `pg` mostra um aviso de depreciação ("client.query() when the client is already executing
a query") durante `addPosition`; vem da camada do app, que já existia, e não foi alterada.

## Atualização pela spec 117 (2026-11-18)

- O lote JSON-RPC roda os itens em ordem, um depois do outro (antes, em paralelo): duas escritas do mesmo lote não disputam o
  saldo da posição.
- Toda gravação de Investimentos segura a trava da competência (`lockMonths`), pelo MCP ou pelas telas.
- As gravações do MCP não guardam entrada de desfazer (`runAsUser(…, { undo: false })`), e a fotografia do mês não é mais
  lida à toa.
- `salvar_metas_alocacao` descreve o que sempre fez: salva o plano ativo, exige todas as metas (chave faltando ou sobrando é
  recusada) e ignora o valor enviado para a moeda sobre o total, que é calculada.
