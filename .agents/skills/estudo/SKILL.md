---
name: estudo
description: Cria um exemplo simulado e executável de como uma parte do app funciona, em estudo/<modulo>/, com comentários e console.log. Use somente quando o usuário digitar /estudo <tema> (Claude Code) ou $estudo <tema> (Codex), ou pedir a skill estudo pelo nome. Não use por conta própria.
argument-hint: "<tema, ex.: autenticação>"
---

# estudo

Tema: `$ARGUMENTS`

(O Claude Code troca o marcador acima pelo texto digitado depois de `/estudo`. O Codex não troca: lá o tema é o texto que acompanhou a chamada. Se estiver vazio, pergunte qual é.)

Esta skill é só o procedimento. As regras do formato estão em [estudo/AGENTS.md](../../../estudo/AGENTS.md): leia-o antes de criar qualquer arquivo e siga-o, sem repetir essas regras aqui.

## Passos

1. **Ache o módulo real.** Procure o código do tema em `src/modules/` e `src/app/`, e leia os arquivos de verdade: o exemplo tem que bater com o código. Se o tema não existir no app, pergunte antes de criar algo.
2. **Crie o arquivo** `estudo/<modulo>/<tema>.ts` (nome curto, sem acento, como `login.ts`), conforme `estudo/AGENTS.md`. Se a pasta do módulo já existir, adicione o arquivo e não mexa nos outros.
3. **Rode** com `pnpm exec tsx estudo/<modulo>/<tema>.ts` e confira que os passos aparecem na ordem.
4. **Verifique** com `pnpm exec eslint estudo/<modulo>` e `pnpm exec tsc --noEmit`. Se o `tsc` falhar em algo fora de `estudo/`, reporte sem corrigir. Confirme também que o arquivo não importa nada de `src/`.
5. **Responda** com o caminho do arquivo, um resumo da saída e o que o exemplo simplifica em relação ao código real.

Não edite o app, não faça commit e não invente comportamento. Se algo não estiver claro no código, diga.
