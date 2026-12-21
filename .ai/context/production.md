# Produção: Vercel e Neon

O app roda na Vercel (Next.js, funções em São Paulo) com o banco no Neon (Postgres). Cada
push na `main` publica a produção; a `dev` é o trabalho do dia a dia e a Vercel não a
publica ([fluxo de Git](../../docs/git-workflow.md)). As cotações vêm da função agendada no
Neon ([operação](../../docs/quote-sync-job.md)).

O build da Vercel aplica as migrações só na produção, pela conexão direta, e depois roda o build:

```bash
if [ "$VERCEL_ENV" = production ]; then DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm exec prisma migrate deploy; fi && pnpm run build
```

As variáveis de ambiente estão em [Configuração](../../docs/configuracao.md).

## Registro privado

IDs dos projetos, endereço do app, histórico de deploys, snapshots do Neon e os passos
pendentes da produção ficam no registro privado do dono, em
`.private/context/production.md` ([privacidade](../../docs/privacidade.md)). Quem
mantém uma instalação própria registra a sua no mesmo lugar.

Depois de cada deploy novo, se o usuário não relatou problema, o agente cria um snapshot
novo do Neon, trocando o anterior (regra e snapshot atual no registro privado).
