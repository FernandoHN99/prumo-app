import { z } from "zod";

import type { Competence } from "@/lib/competence";
import { formatCents as brl, MAX_AMOUNT_CENTS, parseAmountInput, type Cents } from "@/lib/money";
import { redactIdentifiers } from "@/modules/documents/domain/redaction";
import { defaultTaxable, type IsoDate, type PayslipKind } from "@/modules/income/domain/income";
import type { Hours } from "@/modules/income/domain/overtime";
import type { PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Leitura do holerite em PDF (spec 101). A IA só transcreve o que está impresso;
// tudo o que decide (competência, tipo da linha, bruto, adicional das horas
// extras, conferência dos totais) é calculado aqui, sem IA, e o usuário confirma
// no formulário antes de gravar. Dinheiro em centavos e horas em centésimos.

// ───────────────────────── o que a IA devolve ─────────────────────────

export const payslipExtractionSchema = z.object({
  employer: z.string().max(120).nullable(),
  reference: z.string().max(40),
  paymentDate: z.string().max(40).nullable(),
  lines: z
    .array(
      z.object({
        code: z.string().max(20).nullable(),
        description: z.string().min(1).max(120),
        quantity: z.string().max(30).nullable(),
        amount: z.string().max(20),
        column: z.enum(["EARNING", "DEDUCTION", "INFORMATIVE"]),
      }),
    )
    .max(80),
  totals: z.object({
    earnings: z.string().max(20).nullable(),
    deductions: z.string().max(20).nullable(),
    net: z.string().max(20).nullable(),
  }),
});

export type PayslipExtraction = z.infer<typeof payslipExtractionSchema>;
export type PayslipExtractionLine = PayslipExtraction["lines"][number];

/**
 * O Gemini recusa o schema com estas palavras-chave (400, testado com a API real em
 * 2026-11-04, apesar de a documentação dizer que são ignoradas). Os limites seguem valendo
 * aqui: o zod confere a resposta com eles.
 */
const UNSUPPORTED_LIMITS = new Set(["maxLength", "minLength", "maxItems"]);

function withoutLimits(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutLimits);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !UNSUPPORTED_LIMITS.has(key)).map(([key, item]) => [key, withoutLimits(item)]));
}

/** Schema JSON pedido ao modelo, derivado do mesmo schema que valida a resposta. */
export const payslipJsonSchema: Record<string, unknown> = (() => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(payslipExtractionSchema) as Record<string, unknown>;
  void _ignored;
  return withoutLimits(schema) as Record<string, unknown>;
})();

export const PAYSLIP_INSTRUCTIONS = `Você transcreve um holerite brasileiro (demonstrativo de pagamento) a partir do texto dele. Só transcreva: não some, não corrija, não interprete e não invente nada. Responda apenas com o JSON do schema.

- "reference": o mês de referência (competência) exatamente como impresso, por exemplo "31/outubro/2026" ou "05/2025". NÃO é a data de pagamento.
- "paymentDate": a data de pagamento, como impressa, ou null.
- "employer": o nome da empresa, como impresso, ou null.
- "lines": uma entrada para cada linha da tabela de eventos, de cima para baixo. "code" é o código do evento (ou null), "description" o nome como impresso, "quantity" a quantidade ou referência como impressa ("200", "009:00 hs", "20 Dias", "8 Avos", "27,50 %") ou null, e "amount" o valor exatamente como impresso, com ponto de milhar e vírgula decimal, sem "R$".
- "column": EARNING se o valor está na coluna de proventos/vencimentos; DEDUCTION se está na de descontos; INFORMATIVE para tudo o que não soma nos totais: bases de cálculo (IR, INSS, FGTS), contribuição do empregador, rubricas informativas e a seção "BASE / OUTROS". Decida pela posição da coluna no texto.
- "totals": os totais impressos de vencimentos/proventos ("earnings"), descontos ("deductions") e líquido ("net"), como impressos, ou null.
- Se a página traz o mesmo holerite duas vezes (vias), transcreva uma só vez.
- Só entram em "lines" linhas de evento com valor em reais. Campos que não são valores (dependentes, faixa do IRRF, filhos, horas do cabeçalho) não são linhas.
- O texto não tem nome, CPF nem conta bancária; não os procure.`;

// ───────────────────────── leitura de valores impressos ─────────────────────────

const MONTH_NAMES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

function monthNumber(name: string) {
  const index = MONTH_NAMES.indexOf(plain(name));
  return index === -1 ? null : index + 1;
}

const competenceOf = (year: string, month: number): Competence | null =>
  month >= 1 && month <= 12 ? `${year}-${String(month).padStart(2, "0")}` : null;

/**
 * A competência do holerite: "31/outubro/2026", "05/2025", "outubro/2026" ou
 * uma data "31/10/2026". Nunca a data de pagamento.
 */
export function parseReference(reference: string): Competence | null {
  const text = plain(reference).replace(/\s+/g, "");
  let match = /^\d{1,2}\/([a-z]+)\/(\d{4})$/.exec(text) ?? /^([a-z]+)\/(\d{4})$/.exec(text) ?? /^([a-z]+)de(\d{4})$/.exec(text);

  if (match) {
    const month = monthNumber(match[1]);
    return month === null ? null : competenceOf(match[2], month);
  }

  match = /^(\d{1,2})\/(\d{4})$/.exec(text);
  if (match) return competenceOf(match[2], Number(match[1]));

  match = /^\d{1,2}\/(\d{1,2})\/(\d{4})$/.exec(text);
  return match ? competenceOf(match[2], Number(match[1])) : null;
}

/** "03/11/2026" → "2026-11-03"; datas impossíveis viram nulo. */
export function parsePaymentDate(text: string | null): IsoDate | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text?.trim() ?? "");

  if (!match) {
    return null;
  }

  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}

const BRL = /^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/;

/** Valor impresso no padrão brasileiro, "10.000,00", em centavos. Qualquer outro formato é recusado. */
export function parseBrl(text: string): Cents | null {
  const compact = text.trim();
  const cents = BRL.test(compact) ? parseAmountInput(compact) : null;
  return cents !== null && cents <= MAX_AMOUNT_CENTS ? cents : null;
}

/** Horas de uma quantidade impressa: "200", "173.33", "009:00 hs" ou "003:01 hs". Dias e avos não são horas. */
export function parseQuantityHours(quantity: string | null): Hours | null {
  const text = quantity?.trim().toLowerCase() ?? "";
  let match = /^(\d{1,4}):(\d{2})(?:\s*hs?)?$/.exec(text);

  if (match && Number(match[2]) < 60) {
    return Number(match[1]) * 100 + Math.round((Number(match[2]) / 60) * 100);
  }

  match = /^(\d{1,4})(?:[.,](\d{1,2}))?(?:\s*hs?)?$/.exec(text);
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

// ───────────────────────── o que o texto manda para a IA ─────────────────────────

/**
 * Tira do texto o que identifica a pessoa, pelo leiaute dos holerites conhecidos
 * (nome, matrícula, cargo, banco, assinatura) e depois os padrões comuns (CPF,
 * conta, e-mail, telefone). O que a leitura precisa continua: empresa, referência,
 * data de pagamento, eventos e totais.
 */
export function redactPayslipText(text: string): string {
  const lines = text.split("\n");
  const kept: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const next = lines[index + 1] ?? "";

    // Cabeçalho de identificação e a linha de valores logo abaixo.
    if (/nome do funcion[aá]rio/i.test(line) || /^\s*NOME\s+MATR[ÍI]CULA/i.test(line) || /^\s*ESTAB\s+CR\s+FUN/i.test(line)) {
      index += 1;
      continue;
    }

    // Referência, banco, agência e conta: só a referência interessa.
    if (/^\s*REFER[ÊE]NCIA\s+BCO/i.test(line)) {
      kept.push(`REFERÊNCIA: ${next.trim().split(/\s+/)[0] ?? ""}`);
      index += 1;
      continue;
    }

    if (/\b(banco|ag[eê]ncia)\s*:/i.test(line) || /recebi em|assinatura|data admiss/i.test(line)) {
      continue;
    }

    kept.push(line);
  }

  return redactIdentifiers(kept.join("\n"));
}

// ───────────────────────── classificação das linhas ─────────────────────────

export type LineCategory = "BASE_SALARY" | "OVERTIME" | "DSR" | "VACATION" | "THIRTEENTH" | "PROFIT_SHARING" | "OTHER";

/** A categoria de uma linha de provento pela descrição impressa, nesta ordem. */
export function classifyEarning(description: string): LineCategory {
  const text = plain(description);

  if (/\bferias\b|\bfer\b|1\/3|abono pecun/.test(text)) return "VACATION";
  if (/13\s*[ºo°]|decimo terceiro|\b13\b/.test(text)) return "THIRTEENTH";
  if (/\bplr\b|particip\w* (nos )?(lucros?|resultados?)/.test(text)) return "PROFIT_SHARING";
  if (/\bdsr\b|descanso semanal/.test(text)) return "DSR";
  if (/horas? extras?|overtime|\bh\.?e\.?\b/.test(text)) return "OVERTIME";
  if (/salario|horas normais|dias normais|vencimento/.test(text)) return "BASE_SALARY";
  return "OTHER";
}

/** O tipo do holerite que a categoria da linha pertence: férias, 13º e PLR têm o seu; o resto é salário. */
export function payslipKindOf(category: LineCategory): PayslipKind {
  return category === "VACATION" ? "VACATION" : category === "THIRTEENTH" ? "THIRTEENTH" : category === "PROFIT_SHARING" ? "PROFIT_SHARING" : "SALARY";
}

// ───────────────────────── conferência e prévia ─────────────────────────

export type PayslipWarning = {
  code:
    | "VALUE_NOT_IN_TEXT"
    | "UNREADABLE_AMOUNT"
    | "EARNINGS_MISMATCH"
    | "DEDUCTIONS_MISMATCH"
    | "NET_MISMATCH"
    | "NO_TOTALS"
    | "REFERENCE_UNREADABLE"
    | "NO_EARNINGS"
    | "COPIES_REMOVED"
    | "OVERTIME_PERCENT_MISMATCH"
    | "OVERTIME_PERCENT_UNKNOWN";
  message: string;
  /** "error": os números podem estar errados; "info": só um aviso. */
  severity: "error" | "info";
};

export type PayslipPreviewRow = {
  kind: PayslipKind;
  /** Tipo em que o holerite diz o que é, como "13º salário". */
  grossCents: Cents;
  taxable: boolean;
  /** Descrições das linhas que formam o valor, para o usuário conferir. */
  descriptions: string[];
};

export type OvertimeLine = {
  description: string;
  hours: Hours;
  amountCents: Cents;
  /** O percentual escrito na descrição, como o "25%" de "OVERTIME 25%". */
  labelPercent: number | null;
  /** O adicional que o valor paga de verdade (50, 75 ou 100), ou nulo se não deu para saber. */
  percent: 50 | 75 | 100 | null;
};

export type PayslipPreview = {
  competence: Competence | null;
  employer: string | null;
  paymentDate: IsoDate | null;
  /** Total de vencimentos impresso. */
  grossCents: Cents | null;
  netCents: Cents | null;
  rows: PayslipPreviewRow[];
  hours: {
    /** Linha do salário-base com horas: dá o valor da hora normal. */
    normal: { hours: Hours; amountCents: Cents; hourlyCents: number } | null;
    overtime: OvertimeLine[];
    dsrCents: Cents;
  };
  checks: { earnings: boolean | null; deductions: boolean | null; net: boolean | null };
  warnings: PayslipWarning[];
  /** O holerite linha a linha (spec 131), gravado quando o usuário salva o mês. O nome do arquivo entra na tela. */
  statement: PayslipStatement;
};

const BOUNDARY = (value: string) => new RegExp(`(?<![\\d.,])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d]|,\\d)`);

/** O valor impresso aparece no texto lido, inteiro e sem ser pedaço de outro número. */
export function appearsInText(text: string, amount: string) {
  return BOUNDARY(amount.trim()).test(text);
}

const PERCENTS = [
  { ratio: 1.5, percent: 50 },
  { ratio: 1.75, percent: 75 },
  { ratio: 2, percent: 100 },
] as const;

/** O adicional que o valor da hora extra paga, comparando com o valor da hora normal. */
export function realOvertimePercent(hours: Hours, amountCents: Cents, hourlyCents: number | null): 50 | 75 | 100 | null {
  if (!hourlyCents || hours <= 0) return null;
  const ratio = amountCents / (hours / 100) / hourlyCents;
  return PERCENTS.find((candidate) => Math.abs(ratio - candidate.ratio) < 0.02)?.percent ?? null;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

type Parsed = { line: PayslipExtractionLine; cents: Cents };

/** Confere a transcrição contra o texto e os totais e monta a prévia do lançamento. */
export function buildPayslipPreview(extraction: PayslipExtraction, text: string): PayslipPreview {
  const warnings: PayslipWarning[] = [];
  const warn = (code: PayslipWarning["code"], message: string, severity: PayslipWarning["severity"] = "error") => warnings.push({ code, message, severity });

  // 1. Cada valor transcrito precisa estar no texto: nada de número inventado.
  const parsed: Parsed[] = [];
  const unreadable: PayslipExtractionLine[] = [];

  for (const line of extraction.lines) {
    const cents = parseBrl(line.amount);

    if (cents === null) {
      // Uma linha informativa que não é valor em reais (como "Dep 00") não pesa nos totais: só se ignora.
      if (line.column !== "INFORMATIVE") unreadable.push(line);
    } else if (!appearsInText(text, line.amount)) {
      warn("VALUE_NOT_IN_TEXT", `O valor ${line.amount} de ${line.description} não aparece no texto do PDF.`);
    } else {
      parsed.push({ line, cents });
    }
  }

  const totals = {
    earnings: extraction.totals.earnings === null ? null : parseBrl(extraction.totals.earnings),
    deductions: extraction.totals.deductions === null ? null : parseBrl(extraction.totals.deductions),
    net: extraction.totals.net === null ? null : parseBrl(extraction.totals.net),
  };

  for (const [name, printed] of [["vencimentos", extraction.totals.earnings], ["descontos", extraction.totals.deductions], ["líquido", extraction.totals.net]] as const) {
    if (printed !== null && !appearsInText(text, printed)) {
      warn("VALUE_NOT_IN_TEXT", `O total de ${name} (${printed}) não aparece no texto do PDF.`);
    }
  }

  const side = (items: readonly Parsed[], column: PayslipExtractionLine["column"]) => items.filter((item) => item.line.column === column);
  let lines = parsed;

  // 2. Vias repetidas na mesma página: se os totais batem com o dobro, só a primeira vale.
  if (totals.earnings !== null && sum(side(lines, "EARNING").map((item) => item.cents)) === totals.earnings * 2) {
    const seen = new Set<string>();
    lines = lines.filter(({ line }) => {
      const key = `${line.code}|${line.description}|${line.amount}|${line.column}`;
      return seen.has(key) ? false : (seen.add(key), true);
    });
    warn("COPIES_REMOVED", "O PDF traz o holerite em duas vias; usei só uma.", "info");
  }

  // 3. Os totais impressos precisam bater com a soma das linhas.
  const earnings = side(lines, "EARNING");
  const deductions = side(lines, "DEDUCTION");
  const earningsCents = sum(earnings.map((item) => item.cents));
  const deductionsCents = sum(deductions.map((item) => item.cents));
  const checks = {
    earnings: totals.earnings === null ? null : earningsCents === totals.earnings,
    deductions: totals.deductions === null ? null : deductionsCents === totals.deductions,
    net: totals.net === null || totals.earnings === null || totals.deductions === null ? null : totals.earnings - totals.deductions === totals.net,
  };

  if (totals.earnings === null && totals.net === null) {
    warn("NO_TOTALS", "Não encontrei os totais do holerite; confira os valores com o PDF.");
  }
  if (checks.earnings === false) {
    warn("EARNINGS_MISMATCH", `A soma dos vencimentos lidos (${brl(earningsCents)}) não bate com o total do holerite (${brl(totals.earnings!)}).`);
  }
  if (checks.deductions === false) {
    warn("DEDUCTIONS_MISMATCH", `A soma dos descontos lidos (${brl(deductionsCents)}) não bate com o total do holerite (${brl(totals.deductions!)}).`);
  }
  if (checks.net === false) {
    warn("NET_MISMATCH", "Vencimentos menos descontos não dão o líquido impresso no holerite.");
  }
  if (earnings.length === 0) {
    warn("NO_EARNINGS", "Não encontrei nenhum provento no holerite.");
  }

  // Um valor ilegível fora das linhas informativas é só um aviso se os totais impressos fecham sem ele.
  const reconciled = checks.earnings === true && checks.deductions === true && checks.net !== false;
  for (const line of unreadable) {
    warn("UNREADABLE_AMOUNT", `O valor "${line.amount}" de ${line.description} não está no formato esperado e foi ignorado.`, reconciled ? "info" : "error");
  }

  const competence = parseReference(extraction.reference);
  if (competence === null) {
    warn("REFERENCE_UNREADABLE", `Não entendi o mês de referência "${extraction.reference}".`);
  }

  // 4. Linhas de provento por tipo de holerite: férias, 13º e PLR separados do salário.
  const byKind = new Map<PayslipKind, { cents: Cents; descriptions: string[] }>();
  let normal: PayslipPreview["hours"]["normal"] = null;
  let dsrCents = 0;
  const overtime: { description: string; hours: Hours; cents: Cents }[] = [];

  for (const { line, cents } of earnings) {
    const category = classifyEarning(line.description);
    const kind = payslipKindOf(category);
    const entry = byKind.get(kind) ?? { cents: 0, descriptions: [] };
    entry.cents += cents;
    entry.descriptions.push(line.description);
    byKind.set(kind, entry);

    const hours = parseQuantityHours(line.quantity);
    if (category === "DSR") dsrCents += cents;
    if (category === "OVERTIME" && hours !== null) overtime.push({ description: line.description, hours, cents });
    if (category === "BASE_SALARY" && hours !== null && hours > 0 && normal === null) {
      normal = { hours, amountCents: cents, hourlyCents: cents / (hours / 100) };
    }
  }

  const overtimeLines: OvertimeLine[] = overtime.map((entry) => {
    const labelPercent = /(\d{2,3})\s*%/.exec(entry.description)?.[1];
    const label = labelPercent ? Number(labelPercent) : null;
    const real = realOvertimePercent(entry.hours, entry.cents, normal?.hourlyCents ?? null);
    const labelled = label === 50 || label === 75 || label === 100 ? label : null;

    if (real !== null && label !== null && real !== label) {
      warn("OVERTIME_PERCENT_MISMATCH", `${entry.description}: o nome diz ${label}%, mas o valor paga ${real}% de adicional. Usei ${real}%.`, "info");
    } else if (real === null && labelled === null) {
      warn("OVERTIME_PERCENT_UNKNOWN", `Não consegui saber o adicional de ${entry.description}; confira as horas extras.`);
    }

    return { description: entry.description, hours: entry.hours, amountCents: entry.cents, labelPercent: label, percent: real ?? labelled };
  });

  const rows = [...byKind.entries()]
    .sort(([a], [b]) => ROW_ORDER.indexOf(a) - ROW_ORDER.indexOf(b))
    .map(([kind, entry]) => ({ kind, grossCents: entry.cents, taxable: defaultTaxable(kind), descriptions: entry.descriptions }));

  return {
    competence,
    employer: extraction.employer?.trim() || null,
    paymentDate: parsePaymentDate(extraction.paymentDate),
    grossCents: totals.earnings,
    netCents: totals.net,
    rows,
    hours: { normal, overtime: overtimeLines, dsrCents },
    checks,
    warnings,
    // Só o que passou na conferência: valor presente no texto, uma via só. Um total que não está no texto fica de fora.
    statement: {
      employer: extraction.employer?.trim() || null,
      reference: extraction.reference.trim() || null,
      paymentDate: parsePaymentDate(extraction.paymentDate),
      earningsCents: printedTotal(extraction.totals.earnings, text),
      deductionsCents: printedTotal(extraction.totals.deductions, text),
      netCents: printedTotal(extraction.totals.net, text),
      sourceName: null,
      lines: lines.map(({ line, cents }) => ({
        code: line.code?.trim() || null,
        description: line.description.trim() || "Sem descrição",
        quantity: line.quantity?.trim() || null,
        amountCents: cents,
        column: line.column,
      })),
    },
  };
}

const printedTotal = (printed: string | null, text: string) => (printed !== null && appearsInText(text, printed) ? parseBrl(printed) : null);

const ROW_ORDER: readonly PayslipKind[] = ["SALARY", "VACATION", "THIRTEENTH", "PROFIT_SHARING", "OTHER"];
