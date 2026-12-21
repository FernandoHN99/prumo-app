// PDF mínimo, de uma página, com linhas de texto em Courier nas posições dadas.
// Os testes de leitura de documentos usam este PDF no lugar de um holerite real.

const CHAR_WIDTH = 4.5;

/** Cada linha vira texto na coluna indicada ("x" em colunas de 4,5 pt), de cima para baixo. */
export function buildTextPdf(lines: readonly { column: number; text: string }[][]) {
  const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const content = lines
    .flatMap((items, row) => items.map((item) => `BT /F1 8 Tf 1 0 0 1 ${(item.column * CHAR_WIDTH).toFixed(2)} ${750 - row * 12} Tm (${escape(item.text)}) Tj ET`))
    .join("\n");
  const stream = Buffer.from(content, "latin1");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream.toString("latin1")}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];

  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

/** O holerite inventado do leiaute novo (mesmos números dos testes de domínio), com nome, CPF e conta. */
export function syntheticPayslipPdf(reference = "31/outubro/2026", extraLine?: string) {
  const row = (...items: [number, string][]) => items.map(([column, text]) => ({ column, text }));

  return buildTextPdf([
    row([30, "Demonstrativo de Pagamento"]),
    row([5, "EMPRESA EXEMPLO LTDA"], [60, "00.000.000/0001-00"]),
    row([5, "NOME"], [60, "MATRÍCULA"]),
    row([5, "MARIA DA SILVA"], [60, "12345"]),
    row([5, "CPF: 123.456.789-09"]),
    row([5, "REFERÊNCIA"], [30, "BCO"], [40, "AG"], [50, "CONTA"]),
    row([5, reference], [30, "341"], [40, "3412"], [50, "12345678-9"]),
    row([5, "DATA DE PAGAMENTO"], [40, "SALÁRIO"]),
    row([5, "03/11/2026"], [40, "10.000,00/MÊS"]),
    row([5, "CONTA"], [40, "QTDE"], [50, "VENCIMENTOS"], [65, "DESCONTOS"]),
    row([5, "0010 Salário Base"], [40, "200"], [50, "10.000,00"]),
    row([5, "0502 DSR (H.E./Adic.Not.)"], [50, "200,00"]),
    row([5, "1601 Horas Extras - 75%"], [40, "4"], [50, "350,00"]),
    row([5, "3034 OVERTIME 25%"], [40, "10"], [50, "750,00"]),
    row([5, "5500 IR Retido"], [65, "1.000,00"]),
    row([5, "5560 INSS"], [65, "800,00"]),
    row([5, "VENCIMENTOS"], [30, "DESCONTOS"], [50, "LÍQUIDO"]),
    row([5, "TOTAIS"], [30, "11.300,00"], [50, "1.800,00"], [65, "9.500,00"]),
    ...(extraLine ? [row([5, extraLine])] : []),
  ]);
}
