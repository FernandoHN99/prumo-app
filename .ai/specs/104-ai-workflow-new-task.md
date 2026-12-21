# 104 — Fluxo de trabalho com IA e a skill `new-task`

Estado: configurada e validada em 2026-11-04, commitada na `dev` e sem
publicação. Não muda o aplicativo. O que foi
**executado** e o que **só foi configurado** estão separados em "Verificação".
Origem: pedido do usuário em 2026-11-04 para otimizar o fluxo com o Claude Code
como orquestrador, usando Superpowers, subagentes, Codex e agent-browser só
onde houver ganho. Fonte durável: [Fluxo de trabalho com IA](../../docs/ai-workflow.md).

## Diagnóstico (fatos observados em 2026-11-04)

- `CLAUDE.md` já era um entrypoint curto (`@AGENTS.md`); o `AGENTS.md` tinha
  25,7 KB, 22 KB deles na seção "Trabalho em andamento". O Codex lê o
  `AGENTS.md` até `project_doc_max_bytes = 32768` (conferido no binário 0.162.0).
- `initial-context.md` (2026-10-02) dizia "nenhuma funcionalidade financeira
  concluída" e era o segundo passo obrigatório de "Como trabalhar": registro
  histórico lido como estado atual.
- Skills em `.agents/skills/`, com links relativos em `.claude/skills/`, e
  `skills-lock.json` (fontes: `emilkowalski/skills`, `Leonxlnx/taste-skill`,
  `prisma/skills`). O Claude Code e o Codex descobrem esse caminho; a
  descoberta pelo link foi vista ao vivo nesta sessão.
- Nenhum plugin de projeto; no usuário só `cowork-plugin-management` (sincronizado
  do claude.ai) e o marketplace `claude-plugins-official`. `~/.claude/settings.json`
  só tem o tema. Codex CLI 0.162.0 já instalado e autenticado (ChatGPT).
- Os testes unitários e de integração usam `node:test` via `tsx` e não têm
  script no `package.json`; o Playwright tem os perfis desktop, Android e iPhone.

## O que foi feito

- **Contexto de entrada.** A seção "Trabalho em andamento" foi movida, sem
  alterar o texto (só os alvos dos links; conferido por ida e volta), para
  [current-state.md](../context/current-state.md). O `AGENTS.md` passou a ~5 KB, com
  o resumo do estado e o ponteiro. O `initial-context.md` ganhou o aviso de
  registro histórico e o `.ai/README.md` e o `docs/README.md` apontam para o
  novo fluxo.
- **Superpowers 7.0.0** (`superpowers@claude-plugins-official`) e **Codex 1.0.6**
  (`codex@openai-codex`) como plugins de **projeto**, declarados em
  `.claude/settings.json` (versionável). Custo fixo por sessão: ~706 e ~327
  tokens. Review gate do Codex desligado.
- **agent-browser 0.41.2** global (`npm i -g`, mais o Chrome for Testing em
  `~/.agent-browser/`) e a skill-stub dele no projeto (`.agents/skills/agent-browser`,
  link em `.claude/skills/`, entrada no `skills-lock.json`). Opcional: o
  Playwright continua sendo a base dos testes.
- **Skill `new-task`**: fonte em `.agents/skills/new-task/SKILL.md`, link
  relativo em `.claude/skills/new-task`. Sem `disable-model-invocation`, para o
  teste e o Codex poderem chamá-la, e com a descrição restringindo o uso a quem
  digitar `/new-task` ou `$new-task`. Não consta em `skills-lock.json`, que só
  registra skills de repositórios externos (o hash vem do upstream).
- **Permissões do projeto**: só `git status|diff|log`, `pnpm check|lint|typecheck`
  liberados. Nada que desabilite permissões.

## Adaptações ao Superpowers (sem alterar o plugin)

As divergências relevantes estão em "Adaptações ao Superpowers" do documento do
fluxo: planos e specs em `.ai/specs/` (não `docs/superpowers/`), sem passos de
commit, sem `finishing-a-development-branch`, pacote de revisão por `git diff`
em vez de `review-package BASE HEAD` (que exige commits) e worktree só quando
houver disputa de arquivos (ela parte do `HEAD`). **Restrição efetiva da
ferramenta:** o `review-package` do subagent-driven-development não funciona sem
commits e não foi adaptado; a alternativa documentada é o diff em arquivo.

## Fora do escopo

Atualizar a stack; mexer em dados financeiros ou nas specs 100 a 103; criar
telas; hooks (os dos plugins são só deles); commit, push, publicação.

## Ativação dos plugins

As skills do Superpowers **não carregam na sessão já aberta** quando o plugin é
instalado: lá `superpowers:verification-before-completion` respondeu "Unknown
skill". Elas entram no início de uma sessão nova (confirmado abaixo) ou por
`/reload-plugins`. As skills do Codex, `new-task` e `agent-browser` apareceram ao
vivo, sem reiniciar.

## Verificação

Executado:

- `claude plugin list`: os dois plugins `enabled`, escopo projeto.
- Codex: `setup --json` com `ready: true`, login ChatGPT, review gate desligado.
- agent-browser: sessão isolada na `holerite-ia-teste` (porta 3121, schema de
  teste), lista de domínios bloqueou `example.com`, login do usuário de teste,
  leitura da página de Recebimentos pela árvore de acessibilidade.
- Descoberta ao vivo, na sessão em que foram instalados, de `new-task`,
  `agent-browser` e das skills do Codex.
- **Descoberta em sessão nova** (2026-11-04, depois do login do `claude`): um
  `claude -p --tools "Skill" --strict-mcp-config` listou 22 skills: as 15 do
  Superpowers, as 5 do Codex, `new-task` e `agent-browser`. Duas tentativas
  anteriores não valeram: com `--model haiku` o prompt passou de 260 mil tokens
  (os MCPs do usuário entram sem carregamento adiado) e sem a ferramenta `Skill`
  não há como listar. Essa sessão também mostrou o hook de início do
  Superpowers disparando. **Não foi exercitado** um `/new-task` digitado numa
  sessão interativa nova.

A completar após os testes controlados (revisão do Codex e execução da
`new-task`): ver a seção seguinte.

## Testes controlados

**`new-task` (executada pelo Skill tool nesta sessão, não por um `/new-task`
digitado em sessão nova).** Tarefa documental: registrar em `docs/ai-workflow.md`
que e2e que editam dados ficam pulados sem mês aberto. Percorreu: `git status`
e branch; contexto mínimo (só o `AGENTS.md` já carregado); fato conferido no
código (`openEditableMonth`, `test.skip`); classificação trivial/pequena, logo
sem spec, subagente nem Codex; edição; verificação proporcional (9 links
relativos, `git diff --check`; sem build nem suíte). O resultado ficou no
documento (parágrafo "Pulado não é aprovado"). A execução achou um defeito da
própria skill, já corrigido: o Claude Code substitui `$ARGUMENTS` em qualquer
lugar do texto, inclusive na frase explicativa, que saiu truncada.
**Não foram exercitados** nesse teste: spec nova, delegação a subagente e Codex
(estes ramos só estão configurados; o Codex foi testado à parte, abaixo) e a
skill `superpowers:verification-before-completion` (indisponível na sessão).

**Codex, revisão adversarial somente leitura (`adversarial-review`, plugin 1.0.6).**
Rodou numa worktree descartável do `HEAD` com só os 14 itens desta mudança
(0 arquivos de `src/`), em segundo plano, sem escrita. Veredito
`needs-attention`, com um achado médio, confirmado por teste e corrigido:
a receita do pacote de revisão (`git diff -- <caminhos>`) ignorava arquivos
novos e alterações em staging (cobriu 5 de 10 arquivos desta própria mudança).
Agora a receita usa `git diff HEAD` mais `git diff --no-index` dos não
rastreados e confere contra o `git status` (cobre os 10). O Codex também não
achou perda de conteúdo na mudança do `AGENTS.md` para o `current-state.md` nem
brecha nas regras de aprovação. A cópia descartável foi removida
(`git worktree remove`). Revisão feita sobre o conteúdo anterior à correção, que não foi
reenviada ao Codex (evitar ciclo de revisão).
