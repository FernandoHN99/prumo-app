# Fluxo de Git e commits

## Aprovação do usuário

Agentes só podem executar commits quando o usuário aprovar
explicitamente. Permissão para implementar ou editar arquivos não
equivale a permissão para fazer commit.

A aprovação vale para o commit ou conjunto de commits autorizado.
Não a estenda a mudanças futuras fora desse escopo. Se a aprovação
já foi dada para o trabalho em questão, não peça novamente.

Antes de solicitar aprovação, conclua o trabalho e as verificações
pertinentes e apresente o escopo e a mensagem proposta. Sem aprovação,
deixe as alterações disponíveis para revisão, sem executar o commit.

**Autorização permanente (2026-12-12):** trabalho pedido pelo usuário, pronto e conferido pode receber commit e merge na
`dev` local sem nova pergunta, para ele testar em `localhost:3000`. Depois do merge, a branch e o worktree da
tarefa são apagados. Só o que é da tarefa: alterações de outra sessão ficam como estão.

**Push da `dev` (2026-12-22):** quando o commit na `dev` local está autorizado, envie-o também para a `origin/dev`, sem nova pergunta:
`git push origin dev`, depois do merge e com o hook de privacidade aprovado. Nunca com `--force`; se o remoto tiver commits que faltam
aqui, pare e avise o usuário. O repositório é público e a Vercel não publica a `dev`. `main`, publicação e produção continuam pedindo
aprovação a cada vez.

## Mensagens

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/):

```text
tipo: descrição
tipo(escopo): descrição
```

O escopo é opcional. Use uma descrição curta e concreta, com um
espaço após os dois-pontos. Escolha o tipo conforme a mudança:

- `feat`: nova funcionalidade.
- `fix`: correção de comportamento.
- `docs`: documentação e contexto do projeto.
- `refactor`: reorganização sem alterar o comportamento.
- `test`: testes.
- `chore`: manutenção e tarefas auxiliares.
- `build` ou `ci`: construção, dependências ou integração contínua.
- `perf`: melhoria de desempenho.
- `style`: formatação sem mudança de comportamento.

Exemplos:

```text
docs: estrutura contexto compartilhado dos agentes
docs: define regras de aprovação e mensagens de commit
feat(carteira): adiciona consulta de posições mensais
fix(cotacoes): corrige conversão de moeda
```

Quando houver incompatibilidade, sinalize com `!` antes dos
dois-pontos ou com um rodapé `BREAKING CHANGE: descrição`.

## Organização do histórico

Mantenha cada commit focado em uma mudança coerente. Separe assuntos
independentes quando isso facilitar a revisão e o entendimento do
histórico. Revise os arquivos e o diff que entrarão no commit para
incluir somente o conteúdo autorizado.

## Branches

Desde 2026-10-05 ([spec 072](../.ai/specs/072-dev-branch-and-local-tools.md)):

- `dev`: o trabalho do dia a dia. Os commits aprovados entram nela primeiro. A
  Vercel não publica essa branch (`vercel.json`), porque o Preview usaria o banco
  da produção;
- `main`: a produção. Cada push publica o app e aplica as migrações. Ela recebe
  a `dev` por PR, um por tarefa, quando o usuário aprovar a publicação
  ([Publicação](#publicação-um-pr-por-tarefa)).

As duas branches têm o mesmo código, e o app é igual na `dev` e na produção: não há
ferramenta só de desenvolvimento na interface (o botão "Atualizar cotações (dev)" saiu
na [spec 115](../.ai/specs/115-no-dev-quote-button.md)). Se uma voltar a ser necessária, ela deve
ficar nas duas branches, atrás de uma única condição, para nenhuma subida para a `main`
precisar desfazer código.

### Cada tarefa no próprio worktree

Toda tarefa que edita arquivos, de qualquer chat ou subagente escritor, usa um
worktree próprio, criado a partir da `dev`, na pasta irmã da principal. Motivo
(2026-12-21): vários chats editavam direto a pasta da `dev` ao mesmo tempo,
misturavam alterações e cada um encontrava arquivos que não eram seus.

```bash
git worktree add ../wt-<tarefa> -b <tarefa> dev
```

- O worktree é o único lugar onde a tarefa edita, testa e commita. Ninguém edita a
  pasta principal: ela só recebe o `git merge <tarefa>`, rodado nela, porque a `dev`
  está aberta lá e não pode ser aberta em outro worktree. Se ela tiver alterações
  não commitadas nos mesmos arquivos, o merge para: elas são de outro chat; avise o
  usuário em vez de mexer nelas.
- Subagente que escreve código recebe um worktree próprio; nunca dois escritores
  na mesma pasta.
- Quando o usuário precisa ver o resultado (tela, fluxo), ele valida antes do merge,
  num servidor subido no próprio worktree, numa porta a partir de 3200. O passo a
  passo está na seção 7 da skill [new-task](../.agents/skills/new-task/SKILL.md).
- Ao concluir, o commit e o merge na `dev` local seguem a autorização acima. Depois
  do merge, remova o worktree (`git worktree remove ../wt-<tarefa>`) e apague a
  branch (`git branch -d <tarefa>`).
- Um worktree nunca leva alterações não commitadas da pasta principal: ele parte do
  commit da `dev`. Se a tarefa depender de algo ainda não commitado, commite antes
  ou peça o que falta.
- Banco de teste: um chat escreve por vez no schema de testes. Antes de rodar um
  e2e que grava, confirme que nenhum outro chat o está usando. Os servidores de
  desenvolvimento precisam de porta própria em cada worktree.

## Publicação: um PR por tarefa

Decisão do usuário em 2026-12-22. Quem abre o PR, faz o merge e cuida do pós-deploy é a IA que
publica a tarefa. Não há automação por horário nem merge automático no GitHub: um robô não
sabe se a tarefa pede snapshot, variável nova ou republicação do job de cotações.

1. **Autorização.** O usuário testa a tarefa na `dev` e diz que pode publicar. Isso vale para o ciclo
   inteiro daquela tarefa (PR, merge e os passos listados no PR), e só para ela. Passo destrutivo ou
   não previsto no que foi apresentado pede nova pergunta.
2. **Ponto da `dev`.** O PR sai de uma branch criada no commit em que a tarefa terminou na `dev`, não da
   `dev` inteira, para o que entrar depois ficar no PR seguinte:

   ```bash
   git fetch origin
   git log --oneline origin/main..<commit>   # só os commits da tarefa
   git push origin <commit>:refs/heads/publicar-<tarefa>
   gh pr create --base main --head publicar-<tarefa>
   ```

3. **Ordem.** As tarefas são publicadas na ordem em que entraram na `dev`: publicar a segunda antes da
   primeira leva as duas. Se o `git log` acima mostrar commit de outra tarefa, pare e apresente ao
   usuário. Publique logo depois do teste, sem acumular; tarefa que ainda não pode ir ao ar fica no
   próprio worktree, fora da `dev`.
4. **Descrição do PR.** O que muda, migrações, riscos, verificações feitas, como voltar e duas listas: o
   que fazer **antes** do merge (snapshot, variáveis) e **depois** do deploy (job de cotações, conferências).
   O repositório é público: sem dados pessoais, IDs da infraestrutura nem valores reais
   ([Privacidade](privacidade.md)).
5. **Merge.** Com os passos de antes feitos e as verificações do PR aprovadas, a IA faz o merge com commit de
   merge (`gh pr merge --merge --delete-branch`), nunca squash nem rebase, que separariam o histórico das
   duas branches. Se nenhuma verificação rodar no GitHub, rode-as localmente e registre isso no PR.
6. **Depois do deploy.** Confira o deploy, as migrações, `/api/health` e os erros, e execute a lista de
   depois. Só então a tarefa conta como publicada: atualize o estado da spec e o registro privado de
   produção. O snapshot segue a [regra da produção](../.ai/context/production.md#registro-privado). Se algo
   falhar, avise o usuário e proponha a volta.
