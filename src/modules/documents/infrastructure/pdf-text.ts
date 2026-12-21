import { getDocumentProxy } from "unpdf";

import { ExtractionError } from "@/modules/documents/domain/extractor";

// Texto de um PDF que já tem camada de texto (spec 101). Escaneados e fotos
// ficam para depois: sem texto, a leitura recusa o arquivo. O texto sai com o
// leiaute das colunas preservado, como o `pdftotext -layout`, porque o holerite
// diferencia vencimentos de descontos pela posição.

export const MAX_PDF_BYTES = 2 * 1024 * 1024;
export const MAX_PDF_PAGES = 5;

/** Largura de um caractere, em pontos do PDF, para converter a posição em coluna. */
const CHAR_WIDTH = 4.5;
/** Itens da mesma linha: a diferença de altura até aqui ainda é a mesma linha. */
const LINE_TOLERANCE = 2.5;
/** Vão menor que isto entre dois itens é só um espaço (palavras da mesma frase). */
const WORD_GAP = 6;

export type PositionedText = { text: string; x: number; y: number; width: number };

/** Linhas de texto a partir dos itens posicionados da página, de cima para baixo. */
export function layoutLines(items: readonly PositionedText[]): string[] {
  const rows: { y: number; items: PositionedText[] }[] = [];

  for (const item of [...items].filter((entry) => entry.text.trim() !== "").sort((a, b) => b.y - a.y)) {
    const row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= LINE_TOLERANCE);

    if (row) {
      row.items.push(item);
    } else {
      rows.push({ y: item.y, items: [item] });
    }
  }

  return rows
    .sort((a, b) => b.y - a.y)
    .map((row) => {
      let line = "";
      let end = 0;

      for (const item of row.items.sort((a, b) => a.x - b.x)) {
        const text = item.text.trim();
        const gap = item.x - end;

        if (line !== "" && gap < WORD_GAP) {
          line += " ";
        } else {
          const column = Math.round(item.x / CHAR_WIDTH);
          line += " ".repeat(Math.max(line === "" ? column : column - line.length, line === "" ? 0 : 2));
        }

        line += text;
        end = item.x + item.width;
      }

      return line.trimEnd();
    })
    .filter((line) => line !== "");
}

/** Confere o arquivo (PDF de verdade, tamanho e páginas) e devolve o texto das páginas. */
export async function readPdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  if (bytes.length === 0 || bytes.length > MAX_PDF_BYTES) {
    throw new ExtractionError("UNREADABLE_DOCUMENT", "O PDF passa de 2 MB ou está vazio.");
  }

  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") {
    throw new ExtractionError("UNREADABLE_DOCUMENT", "O arquivo não é um PDF.");
  }

  let pdf;

  try {
    // O pdf.js assume o buffer: passa uma cópia.
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch {
    throw new ExtractionError("UNREADABLE_DOCUMENT", "Não consegui abrir o PDF. Ele pode estar protegido por senha ou corrompido.");
  }

  if (pdf.numPages > MAX_PDF_PAGES) {
    throw new ExtractionError("UNREADABLE_DOCUMENT", `O PDF tem ${pdf.numPages} páginas; o limite é ${MAX_PDF_PAGES}.`);
  }

  const pages: string[] = [];

  for (let number = 1; number <= pdf.numPages; number += 1) {
    const content = await (await pdf.getPage(number)).getTextContent();
    const items = content.items.flatMap((item) =>
      "str" in item ? [{ text: item.str, x: item.transform[4] as number, y: item.transform[5] as number, width: item.width }] : [],
    );
    pages.push(layoutLines(items).join("\n"));
  }

  const text = pages.join("\n\n").trim();

  if (text.length < 20) {
    throw new ExtractionError("UNREADABLE_DOCUMENT", "O PDF não tem texto (parece escaneado). Por enquanto só leio PDFs com texto.");
  }

  return { text, pages: pdf.numPages };
}
