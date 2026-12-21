# Desenvolvimento local

O Prumo roda inteiro na máquina, sem depender da nuvem: o app fica no macOS (`pnpm dev`, com recarga
rápida) e os serviços ficam no Docker, pelo `compose.yaml`. Cada serviço local fala o mesmo protocolo
do serviço da produção, então o código é o mesmo; só mudam os endereços no `.env`.

| Produção | Local | Endereço local |
|---|---|---|
| Neon (Postgres) | Postgres 18 | `127.0.0.1:5432` |
| Cloudflare R2 (anexos) | MinIO, API S3 | API `127.0.0.1:9000`, console http://127.0.0.1:9001 |
| Resend (e-mail) | Mailpit, por SMTP | SMTP `127.0.0.1:1025`, caixa de entrada http://127.0.0.1:8025 |
| Google Gemini (holerites) | Gemini falso (opcional) | `127.0.0.1:4010` |
| Provedores de cotação | os mesmos, com as suas chaves | sem chave, o app abre sem cotações novas |

## Primeira vez

Pré-requisitos: Docker (Docker Desktop ou OrbStack), Node 24 (`mise install` usa o `.mise.toml`) e pnpm.

São três arquivos de variáveis ([Configuração](configuracao.md)): `.env.local` para a máquina,
`.env.test` para os testes e `.env` para os valores de produção (só quem publica precisa dele).

```bash
cp .env.local.example .env.local
cp .env.test.example .env.test
```

Gere um segredo para as sessões e ponha em `BETTER_AUTH_SECRET` no `.env.local`:

```bash
openssl rand -base64 32
```

Tudo no Docker, sem Node na máquina (o app aplica as migrações ao subir):

```bash
docker compose --profile app up -d
docker compose logs -f app      # espera o "Ready", depois Ctrl+C
```

Ou só os serviços no Docker e o app no macOS, com recarga mais rápida:

```bash
docker compose up -d
pnpm install
pnpm db:migrate
pnpm dev
```

Crie a sua conta em http://localhost:3000 (o e-mail precisa estar em `AUTH_ALLOWED_EMAILS` no `.env.local`) e
conceda as áreas pessoais, como em [Configuração](configuracao.md#primeira-instalação).

## No dia a dia

```bash
docker compose up -d                  # sobe os serviços (os dados ficam nos volumes)
docker compose --profile app up -d    # os serviços e o app
docker compose logs -f app            # o terminal do app no Docker
docker compose ps          # confere se estão de pé
docker compose down        # para, mantendo os dados
docker compose down -v     # para e apaga banco, anexos e e-mails locais
```

- **E-mails:** "Esqueci minha senha" envia para o Mailpit; abra http://127.0.0.1:8025 para ver a mensagem
  e o link. Nada sai da máquina.
- **Anexos:** holerites e fotos vão para o bucket `prumo-local` do MinIO; o console em
  http://127.0.0.1:9001 entra com `LOCAL_STORAGE_USER` e `LOCAL_STORAGE_PASSWORD`.
- **Leitura de holerites sem chave do Gemini:** `docker compose --profile ia up -d` e, no `.env`,
  `GEMINI_API_KEY=qualquer-coisa` e `GEMINI_API_BASE=http://127.0.0.1:4010/v1beta/models` no `.env.local`
  (com o app no Docker, `DOCKER_GEMINI_API_BASE=http://gemini:4010/v1beta/models`). O Gemini falso
  devolve uma leitura fixa, boa para testar o fluxo.
- **Cotações:** `pnpm quotes:sync` atualiza o banco local com os provedores (precisa das chaves no `.env`).
- **Testes que gravam:** use um schema de teste (`pnpm db:test-schema`), como em
  [Fluxo de trabalho com IA](ai-workflow.md).

## Falar com a nuvem a partir da máquina

Para testar contra um serviço real, troque só as linhas dele no `.env.local`:

- R2: apague `R2_ENDPOINT` e use as chaves de um bucket de desenvolvimento (nunca o da produção);
- Resend: apague `SMTP_URL` e preencha `RESEND_API_KEY` e `RESEND_FROM`;
- Gemini: apague `GEMINI_API_BASE` e use uma chave real.

## Problemas comuns

- **Porta ocupada** (5432, 9000, 1025…): outro Postgres ou serviço local já usa a porta. Pare o outro, ou
  mude `POSTGRES_PORT` no `.env.local` (e a porta em `DATABASE_URL`); para o app no Docker, `APP_PORT`.
- **"DATABASE_URL aponta para o Neon em desenvolvimento"**: falta o `.env.local`, e o Next.js caiu no `.env`
  de produção. Crie o `.env.local` a partir do modelo.
- **O Docker trava** (os comandos do banco não respondem): no OrbStack, `orbctl restart docker`.
- **"R2_ENDPOINT precisa ser https…"**: use `http://127.0.0.1:9000` ou
  `http://localhost:9000`; outro host só com https.
