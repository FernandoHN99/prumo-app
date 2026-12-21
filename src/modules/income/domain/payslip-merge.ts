import { formatCents as brl, type Cents } from "@/lib/money";
import { monthBounds, PAYSLIP_KIND_LABELS, type IsoDate, type PayslipKind } from "@/modules/income/domain/income";
import { legacyNetCarrier } from "@/modules/income/domain/income-legacy";
import type { PayslipPreview, PayslipPreviewRow } from "@/modules/income/domain/payslip-document";

// Como a prévia do holerite entra num mês (spec 101). Fica à parte do schema da
// leitura para o formulário, que roda no navegador, não carregar o zod.

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export type ExistingPayslip = { kind: PayslipKind; grossCents: Cents };

export type MergedPayslipRow = PayslipPreviewRow & {
  startsOn: IsoDate;
  endsOn: IsoDate;
  employer: string;
  /**
   * O líquido da linha (spec 107). O PDF tem um líquido só: ele fica na linha que o leva (o Salário de
   * maior bruto entre as acrescentadas) e as outras ficam com zero. Nulo: o PDF não trouxe o líquido,
   * e o usuário o digita.
   */
  netCents: Cents | null;
};

export type PreviewMerge = {
  /** Linhas novas do holerite para somar às que o mês já tem. */
  added: MergedPayslipRow[];
  /** Linhas do PDF que o mês já tinha (mesmo tipo e mesmo valor). */
  skipped: PayslipPreviewRow[];
  /** Texto curto do que foi e do que não foi aplicado. */
  notes: string[];
};

/** Nome da empresa do PDF, reconhecido entre as já usadas ("ACME" ⊂ "1234-ACME DO BRASIL..."). */
export function matchEmployer(printed: string | null, known: readonly string[]) {
  const cleaned = (printed ?? "").replace(/^\d+\s*-\s*/, "").replace(/\s+/g, " ").trim();
  const wanted = plain(cleaned);
  const match = known.find((name) => name.trim() !== "" && wanted.includes(plain(name)));
  return match ?? cleaned;
}

/**
 * O que a prévia acrescenta a um mês. Uma linha que o mês já tem (mesmo tipo e
 * mesmo valor) não entra de novo: é o caso das férias, que aparecem no PDF das
 * férias e de novo no do mês. O líquido do PDF só entra quando alguma linha entra, e
 * fica na linha que o leva (spec 107).
 */
export function mergePayslipPreview(
  preview: PayslipPreview,
  existing: readonly ExistingPayslip[],
  knownEmployers: readonly string[],
): PreviewMerge {
  const bounds = preview.competence ? monthBounds(preview.competence) : null;
  const employer = matchEmployer(preview.employer, knownEmployers);
  const added: MergedPayslipRow[] = [];
  const skipped: PayslipPreviewRow[] = [];
  const notes: string[] = [];

  for (const row of preview.rows) {
    if (existing.some((payslip) => payslip.kind === row.kind && Math.abs(payslip.grossCents - row.grossCents) <= 1)) {
      skipped.push(row);
      notes.push(`${KIND_NAMES[row.kind]} de ${brl(row.grossCents)} já estava lançado; não entrou de novo.`);
    } else if (bounds) {
      added.push({ ...row, employer, startsOn: bounds.first, endsOn: bounds.last, netCents: 0 });
    }
  }

  const carrier = legacyNetCarrier(added.map((row, index) => ({ id: String(index), kind: row.kind, grossCents: row.grossCents, createdAt: index })));
  const carrierRow = carrier ? added[Number(carrier.id)] : null;

  if (carrierRow) {
    // Líquido ausente ou zero no PDF: o campo fica vazio para o usuário digitar.
    carrierRow.netCents = (preview.netCents ?? 0) > 0 ? preview.netCents : null;
  }

  if (added.length === 0 && skipped.length > 0) {
    notes.push("Este holerite já estava lançado: nada foi acrescentado.");
  } else if (carrierRow && carrierRow.netCents !== null) {
    notes.push(
      added.length > 1
        ? `O líquido do holerite (${brl(carrierRow.netCents)}) ficou no holerite de ${PAYSLIP_KIND_LABELS[carrierRow.kind]}; as outras linhas ficaram com líquido 0. Divida-o se quiser.`
        : `O líquido do holerite (${brl(carrierRow.netCents)}) entrou no holerite lançado.`,
    );
  } else if (carrierRow) {
    notes.push("O PDF não trouxe o líquido: digite-o no holerite.");
  }

  return { added, skipped, notes };
}

const KIND_NAMES: Record<PayslipKind, string> = {
  SALARY: "O salário",
  VACATION: "As férias",
  THIRTEENTH: "O 13º salário",
  PROFIT_SHARING: "A PLR",
  OTHER: "O valor",
};
