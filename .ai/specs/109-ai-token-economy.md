# 109 — Economia de tokens no fluxo de IA

Estado: documentação entregue em 2026-11-05, aguardando aprovação do commit.
Sem mudança no aplicativo. Escopo: `docs/ai-workflow.md`,
`.claude/skills/new-task/SKILL.md` e esta spec. O `AGENTS.md` não mudou.

## Origem

O usuário gastou 36% do limite de 5 horas numa única tarefa grande (spec 107,
Recebimentos) e pediu para reduzir o consumo sem perder qualidade, avaliando
também o Graphify. Fluxo-base: [104](104-ai-workflow-new-task.md); RTK e
Context7: [108](108-node-rtk-context7.md).

## Diagnóstico (fatos do painel de uso da tarefa 107)

| Dado | Valor |
| --- | --- |
| Custo | US$ 9,09 |
| Leitura de cache / saída | 50,4 M tokens / 3,5 k tokens |
| Chamadas com contexto acima de 150 k | 92% |
| "Contexto sempre ativo" | 30% |
| Atribuição aproximada | Superpowers 79% (brainstorming 61%, TDD 18%), `/new-task` 12%, navegador 7% |

**Leitura (inferência a partir desses dados, não medição por chamada):** o
custo vem de **reler um contexto grande a cada chamada** (50,4 M de leitura de
cache contra 3,5 k de saída), e não do tamanho das respostas nem da exploração
do código. A sessão foi longa: cada chamada nova paga de novo o histórico
acumulado, e com 92% das chamadas acima de 150 k isso se multiplica. As duas
alavancas reais são, portanto, **menos chamadas num contexto grande** e
**contexto menor por chamada**.

Medido no repositório em 2026-11-05 (tamanho em bytes, que só aproxima tokens):

- `brainstorming/SKILL.md` 10,1 KB, `test-driven-development/SKILL.md` 9,6 KB,
  `writing-plans/SKILL.md` 10,3 KB. Cada uma, ao ser invocada, entra no
  histórico e é relida em todas as chamadas seguintes. A atribuição de 61% ao
  brainstorming é coerente com um ritual longo (muitas rodadas) num contexto que
  já estava grande, não com o tamanho da skill.
- `AGENTS.md` 5,6 KB, `new-task/SKILL.md` 6,8 KB: pequenos. O contexto de
  entrada do projeto já é enxuto (spec 104); não há ganho grande ali.
- Fixo em toda chamada, independente do projeto: o catálogo de skills (as 25 do
  projeto em `.agents/skills/` mais as de plugins e do usuário, cerca de 80 com
  descrição) e a lista de nomes de ferramentas diferidas (centenas de nomes de
  conectores MCP). Os esquemas não são carregados até serem pedidos, então o
  custo são os nomes e as descrições. **Não medi o total em tokens**; o painel
  chamou isso de "contexto sempre ativo" (30%). Conectores vistos nesta máquina:
  Cloudflare, Notion, Resend, Neon, Vercel e o Gemini Docs. A origem varia: MCP de
  projeto em `~/.claude.json` (Cloudflare, Gemini Docs) e conectores da conta
  claude.ai (Notion, Resend, Neon, Vercel).
- O projeto usa Neon e Vercel só por fora da sessão (migração via `pnpm`,
  deploy por Git); Resend só com o servidor simulado nos testes; Notion e
  Cloudflare não entram no app. Logo, quase nenhum desses conectores é
  necessário numa tarefa comum de código.

## Decisões

1. **Brainstorming completo só com incerteza real de produto.** Pedido que já
   traz o necessário (como a 107) leva no máximo uma rodada de perguntas e segue
   para a spec; não se invoca a skill inteira.
2. **Tarefa grande vira fases, com a spec como ponto de retomada.** Uma sessão por
   fase; ao fim de cada uma, a spec registra o que foi feito, o que falta e o que
   já falhava. Isso zera o histórico acumulado (o fator multiplicador) sem
   perder o estado.
3. **Fase de saída longa vai para subagente de contexto limpo** (atualizar
   fixtures, rodar e2e, revisão), devolvendo só um resumo; modelo mais barato
   quando a fase for mecânica. Subagente não herda o histórico, então a
   economia vem de não carregar essa saída no contexto principal.
4. **Leitura de arquivo grande com `offset`/`limit`**, e `grep` antes de ler.
5. **Contexto fixo: recomendar, não alterar.** O documento lista como o usuário
   pode desativar conectores por sessão ou projeto. Nenhuma configuração do
   usuário foi mudada.
6. **RTK:** o ganho esperado é só na saída de comandos (já filtrada pelo hook),
   que o diagnóstico indica ser parte pequena do custo. Não se promete número.
   Para medir: tarefa comparável, mesmas fases, painel de uso antes e depois, e
   `rtk gain --history` só como complemento. A sessão da 107 começou antes da
   108 e provavelmente não usou o RTK.
7. **Graphify: não adotar agora** (registro abaixo).

## Graphify (Graphify-Labs/graphify, pacote `graphifyy`)

Origem: citado no [Vibe Coding Toolkit](https://github.com/soumatheusgomes/vibe-coding-toolkit),
guias `docs/03-environment-setup.md` e `docs/prompts/12-existing-project-setup.md`.
Não instalei nem executei nada; a avaliação é do uso informado e da estrutura
do projeto. Não li o código do Graphify nesta tarefa.

**Decisão: não adotar agora.**

- O gasto da 107 não foi exploração do código (50,4 M de cache contra 3,5 k de
  saída; o custo é o histórico relido). Um grafo ataca o problema errado.
- O repositório já tem o índice barato: `AGENTS.md`, `.ai/specs/README.md` e
  `.ai/context/current-state.md` (lidos por seção).
- O Graphify acrescentaria contexto fixo (instruções/ferramenta), custo de
  geração e manutenção para manter o grafo atual.
- Os limites do toolkit, se um dia for testado: nada de atualização por Git
  hook; excluir segredos, dependências e arquivos gerados; não enviar o grafo a
  serviços externos; extração semântica só pela integração nativa autorizada.

**Piloto, só se o usuário aprovar** (nada foi instalado): restrito a `src/`, em
modo determinístico (sem extração semântica por provedor pago), excluindo
`raw_file/`, `backups/`, `.data/`, `.env*`, `node_modules/`, `.next*` e anexos.
Critério de sucesso medido: a mesma pergunta de navegação (por exemplo, "onde
se calcula X e quem chama?") respondida com e sem o grafo, comparando tokens
consumidos e acerto. Só segue se o ganho for claro e o contexto fixo adicionado,
pequeno; do contrário, remover.

## Fora do escopo

- Alterar configuração do usuário (conectores, plugins, hooks).
- Remover skills do projeto ou desativar o Superpowers.
- Promessa de economia numérica.

## Verificação

Só Markdown: links relativos conferidos e `git diff --check`. Não houve build
nem testes. Os números do painel são do usuário e não foram reproduzidos aqui.
