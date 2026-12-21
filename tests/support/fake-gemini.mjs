// Gemini de mentira para os testes locais (spec 101): responde no formato do
// `generateContent` com a leitura do holerite inventado de tests/support/pdf.ts,
// usando a REFERÊNCIA que vem no texto recebido. Nunca sai da máquina.
//
//   node tests/support/fake-gemini.mjs            (porta 4010; configuração `gemini-falso`)
//   GEMINI_API_BASE=http://127.0.0.1:4010/v1beta/models GEMINI_API_KEY=qualquer-coisa pnpm dev
//
// Palavras no texto mudam a resposta: "FORCAR-LIMITE" devolve 429 e "FORCAR-LIXO"
// devolve algo que não é JSON.
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4010);

const line = (code, description, quantity, amount, column) => ({ code, description, quantity, amount, column });

const extraction = (reference) => ({
  employer: "EMPRESA EXEMPLO LTDA",
  reference,
  paymentDate: "03/11/2026",
  lines: [
    line("0010", "Salário Base", "200", "10.000,00", "EARNING"),
    line("0502", "DSR (H.E./Adic.Not.)", null, "200,00", "EARNING"),
    line("1601", "Horas Extras - 75%", "4", "350,00", "EARNING"),
    line("3034", "OVERTIME 25%", "10", "750,00", "EARNING"),
    line("5500", "IR Retido", null, "1.000,00", "DEDUCTION"),
    line("5560", "INSS", null, "800,00", "DEDUCTION"),
  ],
  totals: { earnings: "11.300,00", deductions: "1.800,00", net: "9.500,00" },
});

createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    const send = (status, payload) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };

    if (request.method !== "POST" || !request.url?.endsWith(":generateContent") || !request.headers["x-goog-api-key"]) {
      return send(404, { error: { message: "rota desconhecida ou sem chave" } });
    }

    const text = JSON.parse(body)?.contents?.[0]?.parts?.[0]?.text ?? "";
    if (text.includes("FORCAR-LIMITE")) return send(429, { error: { message: "cota" } });
    const reference = /REFERÊNCIA:\s*(\S+)/.exec(text)?.[1] ?? "31/outubro/2026";
    const answer = text.includes("FORCAR-LIXO") ? "isto não é JSON" : JSON.stringify(extraction(reference));
    send(200, { candidates: [{ content: { parts: [{ text: answer }] }, finishReason: "STOP" }] });
  });
}).listen(PORT, process.env.HOST ?? "127.0.0.1", () => console.info(`Gemini de mentira em http://127.0.0.1:${PORT}`));
