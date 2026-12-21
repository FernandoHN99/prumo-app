import type { NextConfig } from "next";

// O Next.js sempre lê o `.env`, que guarda os valores de produção; na máquina, o `.env.local` vale por cima
// (docs/desenvolvimento-local.md). Se ele faltar, o banco cairia no Neon da produção: o desenvolvimento
// recusa, a menos que ALLOW_REMOTE_DATABASE=1 diga que é de propósito.
if (
  process.env.NODE_ENV === "development" &&
  /neon\.tech/i.test(process.env.DATABASE_URL ?? "") &&
  process.env.ALLOW_REMOTE_DATABASE !== "1"
) {
  throw new Error(
    "DATABASE_URL aponta para o Neon em desenvolvimento. Crie o .env.local (cp .env.local.example .env.local) ou use ALLOW_REMOTE_DATABASE=1.",
  );
}

const nextConfig: NextConfig = {
  // O servidor de testes usa outro diretório e não disputa o build do dev.
  distDir: process.env.PRUMO_TEST_DIST_DIR ?? ".next",
  // DEV_LAN_HOSTS: endereços do Mac na rede local, para abrir o `next dev` no celular (docs/ai-workflow.md).
  allowedDevOrigins: ["127.0.0.1", ...(process.env.DEV_LAN_HOSTS?.split(",").filter(Boolean) ?? [])],
  async headers() {
    return [
      {
        // Tela de consentimento do MCP (spec 109): nenhuma página pode embuti-la num quadro
        // para induzir o clique em "Autorizar".
        source: "/autorizar",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
