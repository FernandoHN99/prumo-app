import "./support/env";

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { getDocumentExtractor } from "../src/modules/documents/application/extractor-provider";
import { ExtractionError } from "../src/modules/documents/domain/extractor";
import { remainingIdentifiers } from "../src/modules/documents/domain/redaction";
import { readPdfText } from "../src/modules/documents/infrastructure/pdf-text";
import {
  buildPayslipPreview,
  PAYSLIP_INSTRUCTIONS,
  payslipExtractionSchema,
  payslipJsonSchema,
  redactPayslipText,
} from "../src/modules/income/domain/payslip-document";

// Leitura de documentos pelo terminal (spec 101), sem gravar nada:
//
//   pnpm documents:check <pasta|arquivo.pdf> [--no-ai] [--show] [--leak palavra,...] [--pace segundos]
//       lê os PDFs, tira os dados pessoais e, sem --no-ai, manda o texto ao
//       provedor de IA (GEMINI_API_KEY) e confere o que volta contra os totais
//       do holerite. Com --no-ai só mostra o que seria enviado (use --show para
//       ver o texto) e se sobrou algum identificador; --leak procura palavras
//       (como o seu nome) no texto que seria enviado. Com a IA, espera 13 s
//       entre os PDFs (--pace muda), para caber nos limites por minuto do plano gratuito.
//
// Serve para medir o acerto da leitura nos holerites antigos antes de usá-la.

async function collect(target: string): Promise<string[]> {
  if (target.toLowerCase().endsWith(".pdf")) return [target];
  const entries = await readdir(target, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => (entry.isDirectory() ? collect(path.join(target, entry.name)) : entry.name.toLowerCase().endsWith(".pdf") ? [path.join(target, entry.name)] : [])));
  return nested.flat().sort();
}

async function main() {
  const args = process.argv.slice(2);
  const target = args.find((argument, index) => !argument.startsWith("--") && args[index - 1] !== "--leak" && args[index - 1] !== "--pace");
  const noAi = args.includes("--no-ai");
  const show = args.includes("--show");
  const paceIndex = args.indexOf("--pace");
  const paceSeconds = paceIndex >= 0 ? Number(args[paceIndex + 1]) : 13;
  const leakIndex = args.indexOf("--leak");
  const leaks = leakIndex >= 0 ? (args[leakIndex + 1] ?? "").split(",").filter(Boolean) : [];

  if (!target) {
    console.error("Uso: documents:check <pasta|arquivo.pdf> [--no-ai] [--show] [--leak palavra,...]");
    process.exitCode = 1;
    return;
  }

  const extractor = noAi ? null : getDocumentExtractor();
  const files = await collect(target);
  let clean = 0;
  let calls = 0;

  for (const file of files) {
    const label = path.relative(target.toLowerCase().endsWith(".pdf") ? path.dirname(target) : target, file) || file;

    try {
      const { text } = await readPdfText(new Uint8Array(await readFile(file)));
      const redacted = redactPayslipText(text);
      const identifiers = remainingIdentifiers(redacted);
      const found = leaks.filter((word) => redacted.toLowerCase().includes(word.toLowerCase()));

      if (identifiers.length > 0 || found.length > 0) {
        console.info(`✖ ${label}: sobrou ${[...identifiers, ...found.map(() => "palavra procurada")].join(", ")} no texto a enviar.`);
        continue;
      }

      if (show) console.info(`\n── ${label} ──\n${redacted}\n`);

      if (!extractor) {
        clean += 1;
        console.info(`✔ ${label}: ${redacted.length} caracteres, sem identificadores.`);
        continue;
      }

      if (calls > 0 && paceSeconds > 0) await new Promise((resolve) => setTimeout(resolve, paceSeconds * 1000));
      calls += 1;
      const response = await extractor.extract({ instructions: PAYSLIP_INSTRUCTIONS, text: redacted, schema: payslipJsonSchema });
      const parsed = payslipExtractionSchema.safeParse(response.data);

      if (!parsed.success) {
        console.info(`✖ ${label}: a resposta não segue o schema (${parsed.error.issues[0]?.path.join(".")}).`);
        continue;
      }

      const preview = buildPayslipPreview(parsed.data, redacted);
      const errors = preview.warnings.filter((warning) => warning.severity === "error");
      console.info(
        `${errors.length === 0 ? "✔" : "✖"} ${label}: ${preview.competence ?? "sem competência"}, ${preview.rows.map((row) => `${row.kind} ${row.grossCents / 100}`).join(" + ")}, líquido ${(preview.netCents ?? 0) / 100}, horas extras ${preview.hours.overtime.map((entry) => `${entry.hours / 100} h a ${entry.percent ?? "?"}%`).join(" e ") || "—"}`,
      );
      for (const warning of preview.warnings) console.info(`    ${warning.severity === "error" ? "erro" : "aviso"}: ${warning.message}`);
      if (errors.length === 0) clean += 1;
    } catch (error) {
      console.info(`✖ ${label}: ${error instanceof ExtractionError ? `${error.code} — ${error.message}` : error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.info(`\n${clean} de ${files.length} sem problemas.`);
  if (clean !== files.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
