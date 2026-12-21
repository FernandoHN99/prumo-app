# Prumo

Aplicação de finanças pessoais (carteira de investimentos, renda, previdência, gastos familiares,
saúde) que substitui uma planilha de Excel, construída de forma incremental e auditável, com
desenvolvimento orientado por IA (specs em `.ai/`, regras em `AGENTS.md`).

## Requisitos

- Docker com Docker Compose (o suficiente para rodar tudo, inclusive o app);
- para rodar o app fora do Docker: Node.js 24.20.0 e pnpm 11.

O repositório inclui `.mise.toml` e `.nvmrc` para selecionar a versão
correta do Node.js. O Prisma 7 não oferece suporte ao Node.js 26.

## Ambiente local

Tudo roda na máquina pelo Docker, sem a nuvem: Postgres, MinIO no lugar do R2, Mailpit no
lugar do Resend e, se quiser, o próprio app ([guia completo](docs/desenvolvimento-local.md)).

```bash
cp .env.local.example .env.local
cp .env.test.example .env.test
docker compose --profile app up -d
```

A aplicação fica em `http://localhost:3000` e os e-mails em `http://127.0.0.1:8025`. Todas as
portas ficam presas ao `127.0.0.1`. As variáveis estão em [Configuração](docs/configuracao.md).

O aplicativo pede login ([spec 050](.ai/specs/050-login-and-user-data.md)), e
cada usuário vê só a própria carteira. Gere o segredo das sessões
(`openssl rand -base64 32`) em `BETTER_AUTH_SECRET` e crie a conta pelo
terminal; a senha vem de `AUTH_USER_PASSWORD` ou é gerada e mostrada uma vez:

```bash
pnpm auth:user create voce@exemplo.com "Seu nome"
pnpm auth:user list
```

Pela tela, **Criar conta** só aceita os e-mails de `AUTH_ALLOWED_EMAILS`,
separados por vírgula. Vazio, ninguém cria conta por lá.

Depois de aplicar uma migração, rode `pnpm db:generate`, porque o Prisma 7
não regenera o cliente automaticamente, e reinicie o `pnpm dev`, que mantém o
cliente anterior em memória.

## Verificações

```bash
pnpm db:validate
pnpm db:generate
pnpm check
pnpm build
pnpm test:e2e
```

O teste do Playwright usa o Google Chrome local em desktop e em viewport
mobile. As specs e seu estado ficam em `.ai/specs/`.

Os testes de interface rodam sobre os dados do banco e não gravam dados da
carteira. Eles entram com o usuário de testes, o de `E2E_USER_EMAIL`, com a senha de `E2E_USER_PASSWORD` (no `.env.test`; modelo em `.env.test.example`)
(crie a conta com `pnpm auth:user create` e restaure um backup nela); o login é
a única gravação. Para testar gravações, use um schema de teste no mesmo
PostgreSQL:

```bash
pnpm db:test-schema create teste
```

`DATABASE_URL="$(pnpm --silent db:test-schema url teste)"` aponta qualquer
comando para ele, e `E2E_BASE_URL` leva o Playwright a um servidor já rodando
nesse schema.

## Dados

A forma oficial de carregar, levar e guardar os dados é o backup em JSON:
**Configuração → Backup dos dados** exporta e restaura a carteira do usuário
que entrou, e os comandos abaixo fazem o mesmo pelo terminal, para o usuário
indicado. Os arquivos ficam em `backups/`, fora do Git.

```bash
pnpm backup:export --user voce@exemplo.com
pnpm backup:restore --user voce@exemplo.com backups/<arquivo>.json --apply
```

Sem `--apply`, a restauração só confere o arquivo e mostra o resumo.

O formato do arquivo, as versões e como mudá-lo quando o modelo de dados
mudar estão em [docs/backup-format.md](docs/backup-format.md).

## Atualização de cotações

Preencha no `.env.local` apenas as chaves dos provedores usados pela carteira:

```dotenv
AWESOME_API_KEY=
COINGECKO_API_KEY=
FINNHUB_API_KEY=
ALPHA_VANTAGE_API_KEY=
```

As chaves são lidas somente no servidor. Ao abrir, o aplicativo confere se
faltam competências até o mês corrente e pergunta antes de criá-las (só a
primeira competência de um usuário novo é criada na hora; [spec 078](.ai/specs/078-overview-allocation-tabs-and-touch-charts.md)).
As cotações são atualizadas só
pelo job agendado, fora da navegação: `pnpm quotes:sync` localmente, e a função
do Neon ou o GitHub Actions quando publicados
([spec 053](.ai/specs/053-scheduled-quote-sync.md), [operação](docs/quote-sync-job.md)).
Não há atualização manual ([spec 051](.ai/specs/051-shared-automatic-quotes.md)).
As cotações automáticas são de todos os usuários: cada execução busca os
símbolos devidos de todas as carteiras, grava no histórico diário e recalcula a
competência do mês corrente de cada usuário; as que falharem mantêm o valor
anterior e são avisadas, a cada usuário, pelo nome dos ativos dele. O mesmo job
busca o CDI diário do Banco Central e recalcula a renda fixa configurada a
percentual do CDI ([spec 060](.ai/specs/060-cdi-fixed-income.md)). Na página **Cotações**, em
Posições, uma cotação não encontrada ou com falha pode ser digitada à mão; ela
vale só para quem a digitou, até a próxima atualização bem-sucedida. A página
também mostra o histórico das execuções do mês.
