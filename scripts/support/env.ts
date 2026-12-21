import { config } from "dotenv";

// Variáveis dos comandos locais (scripts e Prisma CLI). Por padrão, o `.env.local`, o ambiente da máquina
// (docs/desenvolvimento-local.md). Para um comando agir na produção, escolha o arquivo dela, com os mesmos
// nomes de variável: `ENV_FILE=.env pnpm auth:user list`. Variável já definida não é trocada.
config({ path: process.env.ENV_FILE || ".env.local", quiet: true });
