# Job agendado das cotações

Fonte principal de como o job das cotações roda e é agendado
([spec 053](../.ai/specs/053-scheduled-quote-sync.md)). A regra do job (o que é
devido, espera depois de falhas, histórico) está na spec; aqui ficam as portas
de entrada, as configurações versionadas e os passos para ligar cada uma.

## Uma função e suas portas

A atualização periódica das cotações automáticas é `syncQuotes`
(`src/modules/quotes/application/sync-quotes.ts`). A navegação lê o que o job
gravou. A conferência de um ticker novo busca apenas seu preço atual; o histórico
continua sendo carregado pelo job.

| Porta | Onde | Uso |
|---|---|---|
| `pnpm quotes:sync` | `scripts/quotes-sync.ts` | local |
| Função do Neon `quotesync` | `jobs/neon/quote-sync.ts`, `jobs/neon/neon.ts` | agendamento em uso, de hora em hora |

As portas fazem a mesma coisa e podem coexistir: a execução é reservada sob um
bloqueio do Postgres, e uma segunda execução ao mesmo tempo sai com `busy`.
Rodar de novo não duplica dados; sem nada devido, sai com `idle` e não cria
execução.

Saída e código de saída: o roteiro e a função escrevem as mesmas linhas
(`describeQuoteSync`). Sai com erro (código 1 no terminal, HTTP 500 na função)
só quando o job não conseguiu rodar ou todas as cotações falharam; falhas de
alguns símbolos ficam registradas no cadastro e na execução. A falha da consulta
da meta Selic também retorna erro, preservando a última taxa disponível.

A [spec 064](../.ai/specs/064-selic-and-dev-quotes.md) acrescenta a meta Selic
(SGS 432, % ao ano), uma tentativa por 24 horas, mesmo sem cotação devida. Desde
a [spec 067](../.ai/specs/067-selic-per-month.md), a primeira consulta traz dez
anos e as seguintes, desde a última observação; as mudanças da taxa ficam em
`reference_rate_points`, para mostrar a Selic de cada competência.
A taxa é informativa e não recalcula posições.

Desde a [spec 079](../.ai/specs/079-auto-income-prefixed-and-movement-filters.md),
cada execução também busca o CDI (SGS 12) e recalcula as posições com
rendimento automático:

- quais posições: renda fixa e caixa em reais, pós-fixados e prefixados, do mês
  corrente e dos meses abertos;
- fechamento atrasado: quando a taxa do último dia útil sai depois da virada, o
  job completa o fechamento do mês anterior e a base do mês novo;
- registro: as linhas `CDI:` e `Rendimento automático:`;
- falhas: uma falha do CDI não marca a execução como falha, e o saldo conhecido
  fica preservado.

## Local

```bash
pnpm quotes:sync
```

Usa o `DATABASE_URL` do `.env.local`. Para testar sem tocar nos dados, aponte para um
schema de teste: `DATABASE_URL="$(pnpm --silent db:test-schema url teste)"
pnpm quotes:sync`.

Nenhuma tela executa o job: nem em `pnpm dev` há botão de atualização (a "Atualizar
cotações (dev)" da [spec 064](../.ai/specs/064-selic-and-dev-quotes.md) e a rota
`/api/quotes/dev-sync` saíram na [spec 115](../.ai/specs/115-no-dev-quote-button.md), para a `dev`
ficar igual à produção). Para atualizar as cotações do banco local, rode `pnpm quotes:sync`.

## Função do Neon (em uso)

O gatilho `quotes-hourly` roda a função de hora em hora. Em 2026-12-21 o agendamento passou alguns dias pelo GitHub
Actions e voltou ao Neon por escolha do usuário; o workflow saiu do repositório. A conexão com o banco
(o `DATABASE_URL` do `.env` de produção) fica gravada na função no deploy: trocar a conexão do banco pede um
`neon deploy` novo.

O banco do app está em `aws-sa-east-1`, região que ainda não tem Neon
Functions. A função fica num projeto do Neon só para jobs, numa região com
Functions (`aws-us-east-1`, a mais próxima), e conecta ao banco de São Paulo
pelo `DATABASE_URL` do `.env` de produção, que `neon.ts` entrega à função como `APP_DATABASE_URL` (o Neon já
injeta um `DATABASE_URL` próprio, do projeto de jobs). O plano Free inclui 10 horas ativas, 400 horas em
espera e 1 milhão de invocações por mês; o job de hora em hora usa uma fração
disso.

`jobs/neon/neon.ts` declara a função `quotesync` e o gatilho `quotes-hourly`
(cron `0 * * * *`, UTC). Escolha do usuário em 2026-10-04, publicada no mesmo
dia no projeto de jobs do Neon (`<id-do-projeto-de-jobs>`; o ID real está em `.private/context/production.md`), branch `main`
(`<id-da-branch>`). O banco desse projeto não é usado.

Para publicar de novo (código novo do job ou chave nova):

1. a CLI do Neon com login: `npx neon auth` abre o navegador;
2. no `.env` da raiz (os valores de produção, fora do Git):
   - `DATABASE_URL`: a conexão **pooled** do banco de produção
     (`neon connection-string main --project-id <id-do-projeto-neon>
     --database-name prumo --role-name prumo_owner --pooled`), trocando `sslmode=require` por
     `sslmode=verify-full`, como na Vercel: com `require`, o `pg` avisa no log
     que o modo muda na próxima versão;
   - `COINGECKO_API_KEY`, `FINNHUB_API_KEY`, `ALPHA_VANTAGE_API_KEY` e, se
     houver, `BRAPI_TOKEN` e `AWESOME_API_KEY` (as mesmas do app local);
   só as variáveis listadas em `env` no `neon.ts` vão para a função;
3. empacotar e publicar:

   ```bash
   pnpm jobs:build
   cd jobs/neon && neon link --project-id <id-do-projeto-de-jobs> --branch main --no-env-pull
   neon deploy --env ../../.env --no-env-pull
   ```

   O `neon link` grava `jobs/neon/.neon`, ignorado pelo `.gitignore` da
   pasta; ele aponta para o projeto de jobs, nunca para o do banco;
4. conferir nos logs (`neon logs query --source function`) a execução com o
   horário do gatilho.

As migrações do banco rodam no build da Vercel: um job novo que dependa de
tabela nova vai ao ar depois do deploy do app. É o caso da spec 079, que
depende das colunas novas dos ativos.

O empacotamento é próprio (`jobs/neon/build.mjs`, com `bundler: "none"` no
`neon.ts`): o cliente do Prisma e o `pg` precisam de um `require` dentro do
módulo ESM, que o empacotamento padrão do Neon não põe. Conferido em
2026-10-04: o pacote de 5,8 MB roda fora do repositório e responde a um
gatilho simulado.

A função recusa chamadas sem o cabeçalho `X-Neon-Trigger-Invocation-Id`, que o
Neon remove de clientes externos.

## Fuso

O dia da cotação e o mês corrente seguem o relógio do processo. A função e o
workflow definem `TZ=America/Sao_Paulo`; localmente vale o fuso da máquina.
