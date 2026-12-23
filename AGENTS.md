# Contexto do projeto

Sistema pessoal de finanças que nasceu de uma planilha de Excel (a original é
privada, em `.private/raw_file/`). O objetivo é substituir suas funcionalidades
por uma aplicação web em Next.js, com maior flexibilidade, controle
e capacidade de evolução.

**Privacidade:** o repositório é público. Se `.private/` existir, leia
`.private/CONTEXT.md` para o contexto pessoal do dono, mas nunca copie para
arquivos versionados um valor que venha de lá, dos `.env*`, do banco, do MCP ou do
material que o usuário mandar: use variável de ambiente, valor de exemplo ou
referência ao registro privado ([regras](docs/privacidade.md)). Em um worktree, a
pasta está no checkout principal.

O projeto entrou em implementação incremental, orientada por specs
pequenas em `.ai/specs/`. O desenvolvimento será AI-first, com Codex
e Claude Code consultando a mesma base de conhecimento.

## Estado atual

O registro de entregas e as decisões vigentes por área estão em
[Estado atual](.ai/context/current-state.md) (leia só a seção da área em que vai
mexer); o índice e o estado de cada spec, em `.ai/specs/README.md`. Em resumo
(atualizado em 2026-12-23; a data de cada fato está junto dele):

- App Next.js na Vercel, banco no Neon. A `dev` é o trabalho do dia a dia; a `main`
  é a produção ([fluxo de Git](docs/git-workflow.md)). As specs 099 a 103 e 105 foram
  para a produção em 2026-11-04, as specs 120 a 126 em 2026-12-07 e as specs 127 a 131 em 2026-12-08; as seguintes trazem a data no [índice](.ai/specs/README.md) ([Produção](.ai/context/production.md)).
- Áreas: todas opcionais, ligadas pelo próprio usuário na seção "Áreas" da Configuração ([spec 121](.ai/specs/121-optional-areas.md),
  no ar desde 2026-12-07): Investimentos, Previdência, Gastos familiares, Renda ("Recebimentos" até a [spec 129](.ai/specs/129-navigation-cash-flow-and-overtime.md), no ar desde 2026-12-08; no menu, Gastos familiares fica dentro dela), Saúde (Remédios,
  [spec 120](.ai/specs/120-health-medications.md)) e as calculadoras do grupo Ferramentas, que não gravam dados: CLT × PJ (`/clt-pj`,
  [spec 114](.ai/specs/114-clt-pj-calculator.md)) e Calculadora de dieta (`/calculadora-dieta`,
  [spec 135](.ai/specs/135-diet-calculator.md), no ar desde 2026-12-13). Cada uma é uma linha de `module_grants`, conferida
  no servidor; desligar só esconde (404) e os dados ficam. Conta nova nasce com Investimentos e as duas calculadoras ligados.
- As telas se atualizam sozinhas quando os dados mudam fora delas (MCP, outro aparelho): marca de mudança por usuário
  (`user_change_marks`, gatilhos no banco), `GET /api/live` e `LiveRefresh` no `AppFrame`
  ([spec 122](.ai/specs/122-live-refresh.md), no ar desde 2026-12-07).
- O app não chama IA: a leitura de holerite pelo Gemini saiu na [spec 143](.ai/specs/143-no-in-app-ai-photo-delete-mcp-parity.md)
  (no ar desde 2026-12-21) e a IA trabalha só pelo MCP; o padrão desacoplado antigo está guardado na spec.
- As cotações vêm só do job agendado (`pnpm quotes:sync`); a abertura do app não
  consulta provedores.
- O Claude lê os dados do app por um MCP, com consentimento OAuth em `/autorizar`
  ([spec 109](.ai/specs/109-mcp-read-only.md), no ar desde 2026-11-10): `POST /api/mcp`, painel "Conexões com o
  Claude" em Configuração e teste no servidor `mcp-teste`. A escrita (escopo `escrita`, opt-in na tela de autorização)
  chega por fases na [spec 111](.ai/specs/111-mcp-write.md): Investimentos, Gastos familiares e Recebimentos (com
  horas extras), no ar desde 2026-11-11 ([Produção](.ai/context/production.md); revisão do Codex feita; falta o teste do
  usuário com o Claude real). Previdência e Projeção pelo MCP, só leitura ([spec 127](.ai/specs/127-mcp-pension-and-projection.md), no ar desde 2026-12-08).
  O ChatGPT também se conecta ([spec 134](.ai/specs/134-mcp-chatgpt.md), no ar desde 2026-12-10; falta o teste com o ChatGPT real).
- A Configuração é uma página só: backup único das áreas (exportar escolhe as áreas num modal) com o histórico de importações por área, Conexões com assistentes e conta com Sair. Os ajustes de cada tela ficam nela, no botão padrão "Ajustes" que abre um modal (as metas da carteira, na Visão geral; as regras das horas extras; o CLT × PJ) ([spec 116](.ai/specs/116-adjustments-button-and-target-modal.md));
  Gastos familiares e Recebimentos já não têm botão de backup ([spec 112](.ai/specs/112-settings-sections-and-unified-backup.md),
  no ar desde 2026-11-18).
- Quem lê e grava o quê entre as áreas, as concessões e o relógio estão em
  [Como as áreas se relacionam](docs/architecture.md#como-as-áreas-se-relacionam); o dia e o mês "de hoje" são os de
  São Paulo em todo o servidor (`src/lib/competence.ts`). A auditoria que gerou o mapa, com as decisões que aguardam o
  usuário, é a [spec 119](.ai/specs/119-areas-audit.md).
- Teste de escrita não toca os dados reais: use um schema de teste
  (`pnpm db:test-schema`) e `E2E_BASE_URL`; anexos locais, `DOCUMENT_STORAGE_DIR`.
  O usuário autorizou os agentes a rodarem `pnpm install`, `pnpm db:migrate` e
  `pnpm db:generate` no ambiente local (e reiniciar o `pnpm dev`).
- Teste manual ou de interface usa sempre a conta local do usuário, a de `E2E_USER_EMAIL` (senha em `E2E_USER_PASSWORD`, no
  `.env.test`), a mesma que ele usa; não crie outra nem dados do zero ([regra](docs/ai-workflow.md#usuário-de-testes)). O usuário testa no servidor do
  worktree da tarefa, antes do commit.
- **Autorizar o commit na `dev` autoriza a cascata inteira daquela tarefa:** commit, merge e push da `dev`, PR para a `main`, merge,
  pós-deploy e remoção do worktree, sem nova pergunta. Sem essa autorização, nada de commit na `dev`
  ([regra e quando parar](docs/git-workflow.md#aprovação-do-usuário)).
- **Cada chat trabalha no próprio worktree, nunca na pasta principal.** Vários chats editando direto a pasta da `dev` ao mesmo
  tempo misturavam alterações, e cada um encontrava arquivos que não eram seus. Toda tarefa que edita arquivos começa com
  `git worktree add ../wt-<tarefa> -b <tarefa> dev` e edita, testa e commita só lá; a pasta principal só recebe o `git merge` da
  tarefa ([Branches](docs/git-workflow.md#branches)). Alterações não commitadas que já estiverem nela são de outro chat: preserve-as.
- Publicação é um PR por tarefa, aberto pela IA, que também faz o merge e o
  pós-deploy ([regra](docs/git-workflow.md#publicação-um-pr-por-tarefa)).
- Mudança de modelo de dados segue [docs/backup-format.md](docs/backup-format.md).
- Depois de cada deploy novo, se o usuário não relatou problema, o agente cria um snapshot novo do Neon, trocando o
  anterior ([regra e snapshot atual em Produção](.ai/context/production.md)).

## Como trabalhar neste projeto

1. Leia `.ai/README.md` para entender a organização do contexto.
2. Para o estado atual, use o resumo acima e o índice `.ai/specs/README.md`;
   `.ai/context/initial-context.md` é registro histórico, e só vale ler quando
   a tarefa pedir as orientações originais do usuário.
3. Leia a spec ativa e somente os demais documentos relevantes à tarefa.
4. Antes de analisar ou modificar uma área, procure e leia os
   `AGENTS.md` existentes no caminho da raiz até essa área.
5. Consulte o código e as fontes referenciadas para verificar
   o comportamento real.
6. Antes de criar ou alterar uma interface, leia o
   [guia de estilos](docs/style-guide.md) e compare os componentes equivalentes
   já usados no app. Reutilize seus tokens, cores e estados em todas as áreas;
   a planilha orienta dados e regras, não a aparência. Preserve a paleta
   acessível dos gráficos e sua distinção em relação aos indicadores e
   formulários, conforme o guia. Cards, painéis, selos, legendas e controles
   do topo vêm dos componentes core (`KpiCard`, `Badge`, `MonthStrip`,
   `YearMonthPicker`, `BottomSheet`, `page-controls.ts`, `premium-panel`), declarados com `tailwind-variants`; detalhar uma área nova não é motivo para refazê-los, e só
   o miolo das tabelas pode ter estilo próprio.
7. Código novo de regra e de acesso a dados segue o
   [padrão de camadas](docs/architecture.md#padrão-de-camadas-spec-142-desde-2026-12-16) (spec 142): entidades e
   regras puras no domínio, casos de uso em classe com `Either`, portas como `interface`, adaptadores do Prisma,
   funções-fábrica com o usuário como parâmetro e testes com repositórios em memória. Ao mexer numa área ainda no
   formato antigo, siga a fase dela na spec 142.

Para conduzir uma tarefa do pedido à entrega (contexto mínimo, spec, skills,
subagentes, Codex, navegador e verificação proporcional), use `/new-task
<descrição>` no Claude Code ou a skill `new-task` no Codex. O fluxo e seus
limites estão em [Fluxo de trabalho com IA](docs/ai-workflow.md), incluindo
arquiteto → aprovação → dev → revisor e Security Audit da Cloudflare. O fluxo
vale também para pedidos sem a skill; as regras deste projeto prevalecem sobre
as skills de qualquer plugin (Superpowers, Codex).

Existirão outros `AGENTS.md` em partes específicas do projeto quando
essas áreas justificarem contexto próprio. Cada arquivo deve trazer
orientações locais e referências, sem repetir o conhecimento global.
Instruções locais aplicam-se à respectiva subárvore.

## Regras gerais

- Respeite o estágio e o escopo autorizado para a tarefa.
- Divida a implementação em specs pequenas, com estado e critérios de
  aceite explícitos, atualizando-as conforme o trabalho avança.
- Diferencie fatos observados, propostas, decisões e questões abertas.
- Atualize a fonte responsável por cada assunto; nos demais lugares,
  use referências.
- Registre descobertas relevantes para permitir continuidade entre
  agentes, seguindo `.ai/README.md`.
- A interface do aplicativo deve servir às tarefas financeiras do usuário.
  Não criar telas ou componentes para narrar andamento do projeto, roadmap,
  pendências de desenvolvimento ou estado de specs; registre isso em `.ai/`
  e informe o usuário pela conversa.
- Não trate sugestões anteriores como decisões aprovadas.
- Depois de criar ou alterar algo, **volte e revise o trabalho como um revisor**, em
  quantas voltas forem necessárias para reduzir o erro possível: releia o diff contra
  o pedido, execute a verificação, olhe o resultado (em tela, no navegador, larga e
  no celular), corrija e reverifique o que a correção toca; pare quando uma volta
  inteira não achar nada novo. O rigor acompanha o tamanho da tarefa
  ([Revisão em voltas](docs/ai-workflow.md#revisão-em-voltas)).
- Antes de preparar ou executar commits, consulte
  [o fluxo de Git](docs/git-workflow.md), fonte das regras de
  aprovação explícita e do padrão de mensagens.
- Preserve a planilha de referência e não copie suas credenciais
  para documentação ou código.
- Dados pessoais e valores reais (e-mails, nomes da família, empregador, salários,
  saldos, IDs da infraestrutura) não entram no Git: código usa variável de ambiente
  ([Configuração](docs/configuracao.md)), specs e testes usam os valores de exemplo de
  [Privacidade](docs/privacidade.md), e o material do usuário vai para `.private/`.
  O hook de commit (`pnpm privacy:check` e `gitleaks`) não deve ser pulado.
- O projeto possui apenas um `CLAUDE.md`, localizado na raiz.
  Não criar novos `CLAUDE.md`. Contextos adicionais devem ser
  representados por `AGENTS.md`.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
