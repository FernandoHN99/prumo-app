# Contexto compartilhado dos agentes

Esta pasta centraliza o contexto de trabalho dos agentes.
Os entrypoints indicam como chegar a esse conhecimento.

## Onde consultar

- `context/current-state.md`: registro corrido do que foi entregue e das
  decisões vigentes por área; leia só a seção da área em que vai mexer.
- `context/initial-context.md`: registro histórico (2026-09/10) dos objetivos,
  das orientações originais do usuário e das questões então em aberto. Não
  descreve o estágio atual.
- `context/excel-analysis.md`: diagnóstico do sistema existente,
  evidências e limitações da análise.
- `context/vba-analysis.md`: funcionamento dos módulos exportados,
  integrações, falhas conhecidas e implicações para a migração.
- `context/production.md`: onde o app está publicado (Vercel e Neon) e a
  configuração do deploy; IDs, histórico e snapshots ficam no registro privado.
- `../.private/` (fora do Git, quando existe): contexto pessoal do dono, notas
  com valores reais e a cópia das specs originais. Leia `.private/CONTEXT.md`;
  nada de lá volta para esta pasta ([privacidade](../docs/privacidade.md)).
- `specs/README.md`: finalidade e evolução das futuras specs.
- [Decisões de arquitetura e funcionamento](../docs/architecture.md):
  escolhas confirmadas e pendências da aplicação.
- [Fluxo de trabalho com IA](../docs/ai-workflow.md): como conduzir uma tarefa
  (skill `new-task`), delegar, usar o Codex e verificar.
- `../docs/README.md`: organização da documentação para humanos.

Comece pelo `AGENTS.md` e pelo índice de specs; depois leia apenas os assuntos
necessários à tarefa. Não carregue toda a documentação sem necessidade.

## Fonte de verdade por assunto

- Descobertas ainda em elaboração ficam em `context/`; as que dependem de valores
  reais do usuário ficam em `.private/context/`, com um resumo com exemplos aqui.
- Demandas definidas e seu acompanhamento ficam em `specs/`.
- Documentação funcional, técnica e decisões arquiteturais destinadas
  a humanos podem ter sua fonte principal em `docs/`.
- O código e a planilha são evidências do comportamento existente;
  specs e decisões registram o comportamento pretendido.

Quando um assunto servir a humanos e agentes, mantenha uma fonte
principal e faça os outros documentos apontarem para ela.

Ao consolidar uma descoberta em uma spec ou documento, substitua
o conteúdo anterior por uma referência e preserve a origem e o
estado da decisão. Não mantenha duas versões ativas da mesma regra.

## Manutenção do contexto

Registre fatos relevantes, decisões expressas pelo usuário e questões
ainda abertas. Informe a fonte e a data quando isso ajudar a verificar
o registro. Não copie conversas inteiras nem apresente hipóteses como fatos.

Atualize o estado existente quando ele mudar. Se documentos, código
ou planilha divergirem, registre a diferença antes de assumir qual
comportamento deve prevalecer na aplicação.

Memórias particulares das ferramentas não substituem o contexto
compartilhado. Conhecimento relevante para o projeto deve ser
registrado aqui ou referenciado à sua fonte principal.

## Extensões futuras

Skills, agentes, workflows, templates e automações são adicionados
quando houver necessidade concreta. As skills compartilhadas ficam em
`.agents/skills/` (fonte), com links relativos em `.claude/skills/`; as
instaladas de repositórios externos constam em `skills-lock.json`, e a
`new-task` é local. O fluxo está em [docs/ai-workflow.md](../docs/ai-workflow.md).

Preserve os formatos e locais de descoberta exigidos por cada
ferramenta. Quando esses recursos precisarem de conhecimento do
projeto, faça-os consultar a fonte compartilhada correspondente.

Uma pasta em `.ai/` não é automaticamente reconhecida como mecanismo
nativo por Codex, Claude Code ou outras ferramentas.
