---
name: new-task
description: Conduz uma tarefa deste projeto do pedido à entrega (contexto mínimo, spec, execução autônoma, delegação, verificação proporcional). Use somente quando o usuário digitar /new-task <descrição> (Claude Code) ou $new-task <descrição> (Codex), ou pedir a skill new-task pelo nome. Não use por conta própria.
argument-hint: "<descrição da tarefa>"
---

# new-task

Tarefa: `$ARGUMENTS`

(O Claude Code troca o marcador acima pelo texto digitado depois de
`/new-task`. O Codex não troca: lá a tarefa é o texto que acompanhou a
chamada. Se ela estiver vazia, pergunte qual é.)

Esta skill é o procedimento. O que ela consulta sob demanda está em
[Fluxo de trabalho com IA](../../../docs/ai-workflow.md) (precedência, adaptações
ao Superpowers, brief de delegação, Codex, matriz de verificação, servidores de
teste). As regras do projeto (`AGENTS.md`, `docs/git-workflow.md`) prevalecem
sobre as skills de qualquer plugin. Não reabra decisões já registradas e
aprovadas.

## 1. Arquiteto: entender (contexto mínimo)

1. `git status`, `git worktree list` e a branch. Arquivos já modificados são de
   outro trabalho: preserve-os; se a tarefa precisar editar um deles, mantenha o
   conteúdo e limite o novo diff ao necessário. Nada de `reset`, `clean`,
   `stash`, troca de branch nem commit na pasta principal (só o `git merge` da
   tarefa, no fim).
   **Worktree por tarefa, sempre:** toda tarefa que edita arquivos vai para um
   worktree próprio, criado a partir da `dev` na pasta irmã:
   `git worktree add ../wt-<tarefa> -b <tarefa> dev`. Edite, teste e commite só
   nele; a pasta principal só recebe o `git merge` da tarefa, rodado nela.
   Motivo: vários chats editando direto a pasta da `dev` misturavam alterações,
   e cada um encontrava arquivos que não eram seus. A regra completa está em
   [Branches](../../../docs/git-workflow.md#branches).
2. Leia nesta ordem, parando quando bastar: o `AGENTS.md` (já carregado) →
   `.ai/specs/README.md` para achar a spec da área → essa spec → os `AGENTS.md`
   da subárvore → o código. Para o estado de uma área, só a seção dela em
   `.ai/context/current-state.md`. `initial-context.md` é histórico.
3. Fixe objetivo, escopo, comportamento esperado e critérios de aceite. Pergunte
   só o que não puder inferir e que mude o que será construído; reúna as
   perguntas numa única rodada, antes da parte que depende delas.
4. Classifique o tamanho (trivial, pequena, média/grande ou bug; tabela no
   documento do fluxo). O ritual acompanha o tamanho: trivial não leva spec,
   plano nem subagente.

## 2. Selecionar ferramentas (sob demanda)

Consulte o catálogo que a sessão já mostra (nome + descrição das skills; sem
ele, `ls .agents/skills`), escolha as pertinentes e leia **só o `SKILL.md`
delas**. Depois decida se precisa de navegador, MCP, subagentes ou Codex.

- Bug: `superpowers:systematic-debugging` antes de corrigir.
- Regra de cálculo ou validação testável: `superpowers:test-driven-development`.
- Incerteza real de produto: `superpowers:brainstorming`, proporcional. Pedido
  claro ou que já traz quase tudo: pule a skill; uma rodada de perguntas basta.
- Next.js: guia pertinente em `node_modules/next/dist/docs/` antes de codar.
- Tela: [guia de estilos](../../../docs/style-guide.md) e componentes
  equivalentes; componentes core e `tailwind-variants`. No máximo uma skill de
  design, que nunca substitui a identidade do app. Movimento: `animate`.
- Prisma: só a skill `prisma-*` do ponto exato (Prisma 7). Modelo de dados:
  [formato do backup](../../../docs/backup-format.md).
- Antes de dar por pronto: `superpowers:verification-before-completion`.
- Revisão de código: [Security Audit da Cloudflare](../security-audit/SKILL.md),
  em modo orientação, com profundidade proporcional às fronteiras afetadas.
  Auditoria completa só por pedido explícito; siga então as seis fases e os
  limites de execução da skill, sem transformar toda revisão numa auditoria.
- Capacidade que falta: procure primeiro entre as instaladas; só instale algo
  externo depois de avaliar procedência e utilidade, e registre.

## 3. Planejar e registrar

Nas tarefas que exigem aprovação, a fase de arquiteto é de planejamento e
leitura (Plan Mode nativo, quando disponível), com brainstorming proporcional.
Se esse modo proibir gravação, apresente o plano no chat e registre-o na spec
somente após sair do modo e obter a aprovação aplicável.

- Trivial: sem registro. Pequena: plano de 3 a 5 linhas no chat.
- Média/grande, ou qualquer mudança de regra, produto ou modelo: use a spec.
  Reutilize a existente se a tarefa for ajuste da mesma fatia ainda não
  publicada; senão crie a próxima. **Descubra o número na hora**
  (`ls .ai/specs | sort | tail -3`, maior + 1): outra sessão pode ter criado uma
  spec. Siga o formato das recentes (por exemplo a 099): Estado, Origem,
  Decisões, Fora do escopo, Verificação.
- O plano fica na seção "Plano" da spec (com `superpowers:writing-plans`
  quando a tarefa for grande). Não grave em `docs/superpowers/`, não inclua
  passos de commit e não duplique o plano em outro documento.
- Tarefa grande: divida o "Plano" em fases e trate a spec como ponto de
  retomada. Ao fim de cada fase, registre feito, pendente e como retomar, e
  sugira ao usuário uma sessão nova para a próxima: o custo vem de reler o
  histórico a cada chamada (seção "Economia de tokens" do documento do fluxo).
- Atualize o índice `.ai/specs/README.md` e, ao final, o campo Estado (com o
  que foi verificado e o que não foi).
- Média, grande ou sensível (dinheiro, modelo de dados, escopo por usuário,
  segurança): apresente o plano e aguarde aprovação explícita antes do dev.
  Aprovação já dada para o mesmo plano vale; não peça novamente. Trivial e
  pequena sem impacto sensível mantêm o caminho curto.

## 4. Dev: executar com autonomia após aprovação aplicável

Com o plano aprovado quando exigido na seção 3, siga sem pedir aprovação entre
etapas rotineiras. Decisões técnicas seguras e reversíveis dentro do plano são
suas. Mudança material de escopo ou decisão de produto volta ao arquiteto e à
aprovação antes da implementação dependente.

Fora da autorização, sempre: commit, merge, push (o da `dev` acompanha o commit
autorizado), publicação, alteração em
produção, ação destrutiva e serviço pago. Decisão de produto que dependa do
usuário: pergunte antes da implementação dependente.

- Ambiente local: `pnpm install`, `pnpm db:migrate`, `pnpm db:generate` e
  reiniciar o `pnpm dev` só quando a mudança exigir.
- Gravação em teste: schema de teste (`pnpm db:test-schema`) e `E2E_BASE_URL`,
  nunca os dados reais. Sem chamadas a serviços pagos. Antes de rodar um e2e
  que grava, confira se outro chat não está usando o mesmo schema de teste; se
  estiver, espere ou pergunte ao usuário.
- Duas tentativas sem avanço no mesmo problema: mude a abordagem ou delegue a
  investigação.

## 5. Delegar só com ganho

Subagentes para partes independentes em arquivos diferentes, pesquisa ampla de
leitura ou revisão independente; nunca para edição trivial ou tarefa acoplada.
Cada delegação leva o brief do documento do fluxo (objetivo, área, contexto por
link, critérios, verificações, modo leitura ou escrita), nunca o histórico.
Fase de saída longa (atualizar fixtures, rodar e2e, revisão) vai para
subagente de contexto limpo, que devolve só o resumo; modelo mais barato se for
mecânica. Leia arquivo grande com `grep` e `offset`/`limit`.
Subagente que escreve código recebe um worktree próprio, criado a partir da
`dev`; nunca dois escritores na mesma pasta. Um escritor por arquivo; revisor é
somente leitura e recebe o pacote de revisão
da tarefa (receita no documento do fluxo: inclui arquivos novos e em staging,
sem commit). Worktree
parte do `HEAD` e não leva alterações não commitadas. Sem delegação recursiva e
sem corrida de escritores: o revisor só lê e devolve achados, e quem criou
corrige. As voltas de revisão (seção 7) são suas. Você integra e valida o
conjunto.

## 6. Revisor independente, proporcional

Depois das voltas do dev, mudanças médias, grandes ou sensíveis exigem revisor
independente, somente leitura, com requisitos e pacote completo da tarefa
(inclusive arquivos novos e staging). Trivial e pequena sem impacto sensível
mantêm autorrevisão proporcional. O escopo é a tarefa, não toda a árvore suja.

No Claude Code, use `/codex:review --wait` para revisão comum; para foco de
segurança com instruções da Cloudflare, use `/codex:adversarial-review --wait`
com o foco explícito. `review` não aceita instruções extras. No Codex, use
subagente revisor em contexto independente; não invoque o próprio Codex em
recursão. Não há agente instalado chamado `codex-reviewer`. O coordenador
chama o revisor; ele não chama outro revisor nem o dev.

Em revisão de código, o revisor lê a Security Audit em modo orientação e aplica
as classes pertinentes; auditoria completa só mediante pedido explícito.
Execução sob a skill exige seu sandbox completo: schema de teste por si só não
basta. Sem os controles, faça leitura estática e registre a validação pendente.
O revisor devolve achados e não corrige; o dev avalia, corrige e reverifica; o
revisor reavalia correções relevantes. Resolva pendências impeditivas ou
apresente-as ao usuário antes da entrega, sem declarar aprovação inexistente.

Codex também pode investigar bug resistente a duas tentativas ou teste sem
causa. `rescue` grava por padrão: peça somente leitura ou use cópia isolada.
Não envie `.env*`, `backups/`, `.data/`, `raw_file/`, holerites, PDFs nem dados
pessoais. Detalhes e comandos: seção Codex do documento do fluxo.

## 7. Revisar em voltas, verificar e entregar

**Depois de criar algo, volte e revise como um revisor, em quantas voltas forem
necessárias** (seção "Revisão em voltas" do documento do fluxo): releia o diff
contra o pedido e o guia de estilos, execute a verificação, **olhe o resultado**
(tela larga e celular, nos casos de tela), corrija e reabra a verificação do que
a correção toca. Pare quando uma volta inteira não achar nada novo; duas voltas
no mesmo achado pedem outra abordagem ou o relato do limite. O rigor acompanha o
tamanho da tarefa: trivial, uma volta curta; média, grande ou sensível (dinheiro,
modelo de dados, escopo por usuário, segurança), as voltas que pedir, com revisor
independente somente leitura nas tarefas médias, grandes ou sensíveis (seção 6).

Verificação proporcional ao impacto (matriz no documento do fluxo): Markdown
não pede build nem suíte; código pede `pnpm check` e o teste da área; tela pede
o cenário no navegador (Playwright como base, agent-browser como complemento
opcional). Não invente comandos e não declare sucesso sem evidência. Diferencie
falha preexistente da introduzida.

**Validação do usuário (tela, fluxo, comportamento).** Quando o resultado pede
que o usuário veja e teste, ele valida no worktree da tarefa, antes do merge na
`dev`:

1. No worktree, copie da pasta principal só o `.env.local` e o `.env.test`
   (nunca o `.env`, que é o da produção) e rode `pnpm install` (o `postinstall`
   gera o cliente do Prisma).
2. Suba o servidor numa porta livre a partir de 3200 (de 3000 a 3150 e a 4020
   são dos [servidores fixos](../../../docs/ai-workflow.md#servidores-de-teste-claudelaunchjson)):
   `AUTH_ALLOWED_HOSTS=localhost:<porta>,127.0.0.1:<porta> mise exec node@24.20.0 -- pnpm exec next dev -p <porta>`.
3. Mande ao usuário `http://127.0.0.1:<porta>` (não `localhost`, cujo cookie é o
   mesmo do :3000 e trocaria a sessão dele), a conta de sempre e o roteiro do
   que conferir.
4. Banco: o `.env.local` aponta para os dados locais dele (`public`), os mesmos
   do :3000, o que basta para conferir telas. Se a tarefa tem migração ou a
   validação grava, suba com `DATABASE_URL="$(pnpm --silent db:test-schema url teste)"`
   e aplique a migração só no schema `teste`; o `public` só a recebe depois do
   merge.
5. Aprovado: pare o servidor que você subiu, faça commit e merge na `dev` local,
   envie a `dev` (`git push origin dev`, sem perguntar)
   e remova o worktree e a branch ([Branches](../../../docs/git-workflow.md#branches)).
   Com problema: corrija no worktree; o servidor recarrega sozinho.
6. Publicação, só com o "pode publicar" do usuário: um PR por tarefa, com merge e
   pós-deploy por sua conta ([Publicação](../../../docs/git-workflow.md#publicação-um-pr-por-tarefa)).

Entregue com: mudanças e arquivos principais; verificações e resultados; as
voltas de revisão e o que cada uma achou (uma linha por volta); revisão
independente, se houve; limites e bloqueios reais; mensagem de commit
sugerida, **sem executar** o commit (`docs/git-workflow.md`).
