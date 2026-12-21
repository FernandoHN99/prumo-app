import { config } from "dotenv";

// Variáveis dos comandos locais (scripts e Prisma CLI): só o `.env.local`, o ambiente da máquina
// (docs/desenvolvimento-local.md). O `.env` guarda os valores de produção e nunca é lido por aqui:
// para um comando agir na produção, passe a variável na linha de comando, como em
// `DATABASE_URL="$PROD_DATABASE_URL_DIRECT" pnpm auth:user list`. Variável já definida não é trocada.
config({ path: ".env.local", quiet: true });
