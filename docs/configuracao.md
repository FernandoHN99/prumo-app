# Configuração: variáveis de ambiente

Tudo que é pessoal ou muda por instalação vem de variável de ambiente
([privacidade](privacidade.md)). São três arquivos, cada um com o seu modelo versionado;
os preenchidos ficam fora do Git:

| Arquivo | Modelo | Para quê | Quem lê |
|---|---|---|---|
| `.env` | `.env.example` | os valores de **produção**, espelho da Vercel | a Vercel (pelo painel), o deploy da função do Neon e o Next.js |
| `.env.local` | `.env.local.example` | o app na **máquina**, com o Docker ([desenvolvimento local](desenvolvimento-local.md)) | `pnpm dev`, scripts, Prisma e o app no Docker |
| `.env.test` | `.env.test.example` | os **testes** (contas de teste), por cima do `.env.local` | testes unitários, de integração e de interface |

Os scripts, o Prisma e os testes **nunca** leem o `.env`: para um comando agir na produção, a
conexão vai na linha de comando (`DATABASE_URL="$PROD_DATABASE_URL_DIRECT" pnpm auth:user list`). O
Next.js lê o `.env` por convenção, mas o `.env.local` vale por cima; por isso o modelo local traz
todas as chaves, e o `pnpm dev` recusa subir com o banco apontando para o Neon
(`ALLOW_REMOTE_DATABASE=1` libera de propósito).

| Variável | Onde | Para quê |
|---|---|---|
| `DATABASE_URL` | `.env.local`, `.env` e Vercel | conexão do app com o Postgres (na Vercel, a pooled do Neon) |
| `DATABASE_URL_UNPOOLED` | `.env` e Vercel (Production) | conexão direta, só para `prisma migrate deploy` no build |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT` | `.env.local` | banco local no Docker (`compose.yaml`) |
| `BETTER_AUTH_SECRET` | `.env.local`, `.env` e Vercel | segredo das sessões (`openssl rand -base64 32`) |
| `BETTER_AUTH_URL` | `.env.local` (opcional) | endereço público do app, quando não é o da Vercel nem o localhost |
| `AUTH_ALLOWED_EMAILS` | `.env.local`, `.env` e Vercel | e-mails que podem criar conta pela tela, separados por vírgula |
| `AUTH_ALLOWED_HOSTS` | `.env.local`, `.env` e Vercel | hosts aceitos pelo login e pelo OAuth do MCP (o domínio próprio do app) |
| `DEV_LAN_HOSTS` | `.env.local` (opcional) | hosts da rede local liberados no `pnpm dev` |
| `ALPHA_VANTAGE_API_KEY`, `COINGECKO_API_KEY`, `FINNHUB_API_KEY`, `AWESOME_API_KEY`, `BRAPI_TOKEN` | `.env.local`, `.env`, Vercel e função do Neon | provedores de cotação |
| `SMTP_URL` | `.env.local` | envia os e-mails por SMTP para o Mailpit do `compose.yaml` (`smtp://127.0.0.1:1025`); tem precedência sobre o Resend |
| `RESEND_API_KEY` | `.env.local`, `.env` e Vercel | envio do e-mail de redefinição de senha na produção |
| `RESEND_FROM` | `.env.local`, `.env` e Vercel | remetente, de um domínio verificado no Resend (`Prumo <no-reply@mail.exemplo.com.br>`) |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_DAILY_LIMIT` | `.env.local`, `.env` e Vercel | leitura de holerites com IA |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | `.env.local`, `.env` e Vercel | anexos (PDF e fotos) no Cloudflare R2 |
| `R2_ENDPOINT` | `.env.local` | endereço S3 no lugar do R2: o MinIO do `compose.yaml` (`http://127.0.0.1:9000`) |
| `LOCAL_STORAGE_USER`, `LOCAL_STORAGE_PASSWORD`, `LOCAL_STORAGE_BUCKET` | `.env.local` | credenciais e bucket que o `compose.yaml` cria no MinIO; iguais às `R2_*` do `.env` local |
| `GEMINI_API_BASE` | `.env.local` | Gemini falso do `compose.yaml` (perfil `ia`), `http://127.0.0.1:4010/v1beta/models` |
| `DOCUMENT_STORAGE_DIR` | `.env.local` (opcional) | guarda os anexos numa pasta local |
| `MCP_EXTRA_REDIRECT_URIS` | `.env.local`, `.env` e Vercel | endereços de retorno extras do OAuth do MCP |
| `PROD_DATABASE_URL`, `PROD_DATABASE_URL_DIRECT` | `.env` | banco de produção para o deploy da função de cotações do Neon e comandos de manutenção |

## Testes (`.env.test`)

| Variável | Para quê |
|---|---|
| `E2E_USER_EMAIL`, `E2E_USER_PASSWORD` | conta local de testes (a do dono, nos schemas `public` e `teste`) |
| `E2E_CARTEIRA_EMAIL`, `E2E_CARTEIRA_PASSWORD` | conta da carteira congelada (`E2E_ACCOUNT=carteira`) |
| `E2E_BASE_URL` | servidor que os testes de interface abrem |
| `AUTH_USER_PASSWORD` | senha usada por `pnpm auth:user` ao criar uma conta |

## Primeira instalação

As migrações criam o banco sem nenhum usuário. Depois de criar a sua conta, conceda a ela
as áreas pessoais e a administração de acessos:

```bash
pnpm auth:access grant voce@exemplo.com admin
pnpm auth:access grant voce@exemplo.com gastos-familiares
pnpm auth:access grant voce@exemplo.com recebimentos
pnpm auth:access grant voce@exemplo.com previdencia
```

(`pnpm auth:access list` mostra as concessões; o cabeçalho de `scripts/access.ts` lista as áreas.)

## GitHub Actions

O único workflow é o de privacidade (gitleaks), que não usa segredos. Se um workflow futuro precisar de
um valor sensível, ele vai em **secrets** do repositório, nunca em variáveis: variáveis não são
mascaradas nos logs, e num repositório público os logs ficam abertos.
