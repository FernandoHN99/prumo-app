# Estudo: exemplos simulados do app

Esta pasta explica, em código simples, como uma parte do app funciona. Nada daqui roda no app nem é importado por ele.

## Estado do piloto — 2026-11-18

A forma de escrever os estudos ainda não foi finalizada nem aprovada pelo usuário.
O exemplo de autenticação continua bem longe do formato ideal que ele deseja.
As orientações abaixo e o `auth/login.ts` são uma tentativa provisória, a ser
refinada junto com ele. Versionar este piloto não significa aprovar seu formato.
Não use o exemplo como modelo consolidado nem crie outros temas sem pedido.

## Quando criar

Quando o usuário pedir para entender ou ver como algo do app funciona, por exemplo "me explica como funciona a autenticação". A forma de pedir é a skill `/estudo <tema>` (Claude Code) ou `$estudo <tema>` (Codex). Pedido de mudança no app não entra aqui.

## Formato

- **Uma pasta por módulo real**, com o mesmo nome do módulo em `src/modules/`: `estudo/auth/` para `src/modules/auth/`.
- **Um arquivo principal executável**, `<tema>.ts` (por exemplo `login.ts`), que roda com `pnpm exec tsx estudo/<modulo>/<tema>.ts`. Sem dependência nova.
- **Autocontido.** Não importe nada de `src/`, nem o banco, nem variáveis de ambiente. O banco é simulado com `Map`, os dados são fictícios e não há segredo real nem dado pessoal.
- **Preserve os nomes reais ao representar tabelas, campos e funções do app.** Nas variáveis que conduzem a simulação, prefira nomes claros para quem está aprendendo. As referências de arquivo e linha fazem a ligação com o código de produção.
- **O código do estudo deve ser claro por si só.** Use nomes que dizem o que cada valor representa, passos em ordem de leitura e condições explícitas. Evite sintaxe abreviada, abstrações e funções auxiliares que obriguem o leitor a pular pelo arquivo para entender o fluxo. Essas orientações são para o exemplo didático; não são uma regra para reescrever o código de produção.
- **Comentários mínimos, diretos e simples.** Explique só o que o código não deixa claro, como uma decisão ou simplificação. Se um trecho precisa de um parágrafo para ser entendido, simplifique o trecho antes de aumentar os comentários.
- **Os logs mostram o que aconteceu.** Use frases curtas em linguagem natural para identificar cada passo e seu resultado, sem transformar a saída numa aula longa.
- **Piloto atual: autenticação.** Ajuste o formato com o usuário nesse exemplo; não crie estudos de outros temas sem pedido.
- **Cada passo cita o arquivo e a linha reais** (`src/...:linha`). Confira as linhas antes de citar.
- **Simplificar é permitido, inventar não.** Quando o exemplo simplifica, diga no comentário ("simplificado: ..."). Se não tiver certeza de como o app faz, leia o código antes.

## Antes de dar por pronto

- `pnpm exec tsx estudo/<modulo>/<tema>.ts` roda sem erro, e a saída mostra os passos na ordem.
- `pnpm exec eslint estudo` passa.
- `pnpm exec tsc --noEmit` passa para os arquivos da pasta. O `next build` faz typecheck de tudo que o `tsconfig.json` inclui, então um erro aqui quebra o deploy.
- Releia o arquivo como revisor: os nomes e as linhas citados existem.

## Não fazer

- Não editar o app a partir de um estudo.
- Não commitar sem pedido explícito.
