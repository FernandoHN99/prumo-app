import { config } from "dotenv";

// Variáveis dos testes: o `.env.test` (contas de teste) vem primeiro e vale por cima do `.env.local` (o app na
// máquina). O `.env`, de produção, nunca entra nos testes. Um arquivo que falta é ignorado.
config({ path: [".env.test", ".env.local"], quiet: true });
