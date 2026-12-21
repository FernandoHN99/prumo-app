import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { decimalToMilli, milliToDecimal } from "@/modules/health/domain/dose";
import { toLocalInput } from "@/modules/health/domain/time";
import { toPlain } from "@/modules/mcp/application/serialize";

// O "antes e depois" das gravações do MCP (spec 111). O app não tem desfazer que atravesse chamadas sem
// estado, então cada ferramenta de escrita devolve o que mudou: o Claude (e o usuário) enxergam o efeito e
// podem reverter pela operação inversa. A leitura passa pelo cliente com escopo do usuário.

type Row = Record<string, unknown>;
export type Rows = Map<string, Row>;

/** Uma lista de linhas por chave: o que entrou, saiu e mudou entre dois retratos. */
export type Changes = {
  incluidas: Row[];
  removidas: Row[];
  alteradas: { id: string; antes: Row; depois: Row }[];
};

export function diffRows(before: Rows, after: Rows): Changes {
  const changes: Changes = { incluidas: [], removidas: [], alteradas: [] };

  for (const [id, row] of after) {
    const previous = before.get(id);

    if (!previous) {
      changes.incluidas.push(row);
    } else if (JSON.stringify(previous) !== JSON.stringify(row)) {
      changes.alteradas.push({ id, antes: previous, depois: row });
    }
  }

  for (const [id, row] of before) {
    if (!after.has(id)) {
      changes.removidas.push(row);
    }
  }

  return changes;
}

export function isEmpty(changes: Changes) {
  return changes.incluidas.length + changes.removidas.length + changes.alteradas.length === 0;
}

export function countChanges(changes: Changes) {
  return changes.incluidas.length + changes.removidas.length + changes.alteradas.length;
}

const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

/** Posições da competência com conta, ativo e rateio: o que as telas mostram e as gravações mexem. */
export async function snapshotPositions(db: PrismaClient, monthId: string): Promise<Rows> {
  const rows = await db.position.findMany({
    where: { portfolioMonthId: monthId },
    orderBy: { id: "asc" },
    select: {
      id: true,
      quantity: true,
      totalBrl: true,
      unitPriceBrl: true,
      strategy: true,
      account: { select: { name: true, institution: { select: { name: true } } } },
      asset: {
        select: { id: true, name: true, ticker: true, liquidity: true, maturityDate: true, assetType: true, cashAccount: true, autoIncome: true },
      },
      allocations: {
        orderBy: [{ assetClass: "asc" }, { subclass: "asc" }, { duration: "asc" }],
        select: { assetClass: true, subclass: true, duration: true, weight: true, ratePercent: true },
      },
    },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      toPlain({
        id: row.id,
        instituicao: row.account.institution.name,
        conta: row.account.name,
        ativoId: row.asset.id,
        ativo: row.asset.name,
        ticker: row.asset.ticker,
        liquidez: row.asset.liquidity,
        vencimento: day(row.asset.maturityDate),
        tipoDoAtivo: row.asset.assetType,
        contaCorrente: row.asset.cashAccount,
        rendimentoAutomatico: row.asset.autoIncome,
        quantidade: row.quantity,
        precoUnitarioBrl: row.unitPriceBrl,
        totalBrl: row.totalBrl,
        estrategia: row.strategy,
        rateio: row.allocations.map((item) => ({
          classe: item.assetClass,
          subclasse: item.subclass,
          prazo: item.duration,
          peso: item.weight,
          percentualDaTaxa: item.ratePercent,
        })),
      }) as Row,
    ]),
  );
}

/** Movimentações (aportes, retiradas, rendimentos) das posições da competência. */
export async function snapshotTransactions(db: PrismaClient, monthId: string): Promise<Rows> {
  const rows = await db.positionTransaction.findMany({
    where: { position: { portfolioMonthId: monthId } },
    orderBy: [{ occurredOn: "asc" }, { id: "asc" }],
    select: {
      id: true,
      positionId: true,
      kind: true,
      occurredOn: true,
      quantity: true,
      unitPriceBrl: true,
      amountBrl: true,
      amountUsd: true,
      exchangeRateBrl: true,
      amountUsdSource: true,
      exchangeRateSource: true,
      note: true,
    },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      toPlain({
        id: row.id,
        posicaoId: row.positionId,
        tipo: row.kind,
        data: day(row.occurredOn),
        quantidade: row.quantity,
        precoUnitarioBrl: row.unitPriceBrl,
        valorBrl: row.amountBrl,
        valorUsd: row.amountUsd,
        cambioBrl: row.exchangeRateBrl,
        origemValorUsd: row.amountUsdSource,
        origemCambio: row.exchangeRateSource,
        observacao: row.note,
      }) as Row,
    ]),
  );
}

/** As competências da carteira: para as operações que criam ou abrem/fecham meses. */
export async function snapshotMonths(db: PrismaClient): Promise<Rows> {
  const rows = await db.portfolioMonth.findMany({ orderBy: { referenceDate: "asc" }, select: { id: true, referenceDate: true, status: true } });

  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, competencia: row.referenceDate.toISOString().slice(0, 7), situacao: row.status === "DRAFT" ? "aberta" : "fechada" },
    ]),
  );
}

/** As metas do plano ativo e a tolerância. */
export async function snapshotTargetPlan(db: PrismaClient): Promise<Rows> {
  const plan = await db.targetPlan.findFirst({
    where: { isActive: true },
    select: { id: true, tolerancePercent: true, targets: { orderBy: { key: "asc" }, select: { key: true, primaryLabel: true, secondaryLabel: true, percentage: true } } },
  });

  if (!plan) {
    return new Map();
  }

  const rows: Rows = new Map();
  rows.set("tolerancia", { id: "tolerancia", toleranciaPercentual: toPlain(plan.tolerancePercent) });

  for (const target of plan.targets) {
    rows.set(`meta:${target.key}`, {
      id: `meta:${target.key}`,
      chave: target.key,
      classe: target.primaryLabel,
      subclasse: target.secondaryLabel,
      // Fração (0 a 1) como o banco guarda; a tela mostra em porcentagem.
      peso: toPlain(target.percentage),
    });
  }

  return rows;
}

// Gastos familiares (spec 111, fase 2). Os retratos cobrem só o que a operação toca (os ids pedidos, a série
// ou o pedido recém-criado), não o livro inteiro: um lote de dezenas de lançamentos custa duas leituras
// pequenas, e a lista de pessoas é curta e vai inteira. Quem lê é o cliente da área (`getFamilyDb`), que
// já conferiu a concessão `FAMILY_EXPENSES`.

/**
 * O que uma operação de Gastos toca: lançamentos por id, e/ou uma série (os lançamentos e a própria série).
 * `seriesIds` são as séries do escopo **resolvidas antes da gravação** (`resolveFamilySeries`): sem isso, apagar
 * uma parcela de uma série que continua existindo a faria sumir do "depois" e ser dada como removida.
 */
export type FamilyScope = { entryIds?: readonly string[]; seriesId?: string; seriesIds?: readonly string[] };

function familyEntryFilter(scope: FamilyScope) {
  const any = [
    ...(scope.entryIds?.length ? [{ id: { in: [...scope.entryIds] } }] : []),
    ...(scope.seriesId ? [{ seriesId: scope.seriesId }] : []),
  ];
  return { OR: any };
}

function familySeriesFilter(scope: FamilyScope) {
  const ids = scope.seriesIds ?? (scope.seriesId ? [scope.seriesId] : []);
  return { id: { in: [...ids] } };
}

/** Fixa as séries do escopo (as dos lançamentos pedidos e a pedida) para os dois retratos olharem as mesmas. */
export async function resolveFamilySeries(db: PrismaClient, scope: FamilyScope): Promise<FamilyScope> {
  const rows = await db.familyEntry.findMany({ where: familyEntryFilter(scope), select: { seriesId: true } });
  const ids = new Set(rows.map((row) => row.seriesId).filter((id): id is string => id !== null));

  if (scope.seriesId) {
    ids.add(scope.seriesId);
  }

  return { ...scope, seriesIds: [...ids] };
}

/** Lançamentos de Gastos familiares do escopo, com o nome da pessoa e a competência 'AAAA-MM'. */
export async function snapshotFamilyEntries(db: PrismaClient, scope: FamilyScope): Promise<Rows> {
  const rows = await db.familyEntry.findMany({
    where: familyEntryFilter(scope),
    orderBy: [{ competence: "asc" }, { installment: "asc" }, { id: "asc" }],
    select: {
      id: true,
      competence: true,
      description: true,
      direction: true,
      amount: true,
      status: true,
      seriesId: true,
      installment: true,
      contact: { select: { id: true, name: true } },
    },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      toPlain({
        id: row.id,
        pessoaId: row.contact.id,
        pessoa: row.contact.name,
        competencia: row.competence.toISOString().slice(0, 7),
        descricao: row.description,
        tipo: row.direction,
        valorBrl: row.amount,
        situacao: row.status,
        serieId: row.seriesId,
        parcela: row.installment,
      }) as Row,
    ]),
  );
}

/** A série (parcelas ou meses gerados juntos) do escopo. */
export async function snapshotFamilySeries(db: PrismaClient, scope: FamilyScope): Promise<Rows> {
  const rows = await db.familySeries.findMany({
    where: familySeriesFilter(scope),
    orderBy: { id: "asc" },
    select: {
      id: true,
      kind: true,
      description: true,
      direction: true,
      amount: true,
      firstCompetence: true,
      count: true,
      contact: { select: { id: true, name: true } },
    },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      toPlain({
        id: row.id,
        pessoaId: row.contact.id,
        pessoa: row.contact.name,
        tipoDaSerie: row.kind,
        descricao: row.description,
        tipo: row.direction,
        valorBrl: row.amount,
        primeiraCompetencia: row.firstCompetence.toISOString().slice(0, 7),
        quantidade: row.count,
      }) as Row,
    ]),
  );
}

/** As pessoas de Gastos familiares. */
export async function snapshotFamilyContacts(db: PrismaClient): Promise<Rows> {
  const rows = await db.familyContact.findMany({ orderBy: [{ normalizedName: "asc" }, { id: "asc" }], select: { id: true, name: true } });
  return new Map(rows.map((row) => [row.id, { id: row.id, nome: row.name }]));
}

/** Os remédios do usuário (spec 120), com a dose padrão como texto decimal. */
export async function snapshotMedications(db: PrismaClient): Promise<Rows> {
  const rows = await db.medication.findMany({
    orderBy: [{ normalizedName: "asc" }, { id: "asc" }],
    select: { id: true, name: true, defaultDose: true, unit: true, archivedAt: true },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        nome: row.name,
        dosePadrao: milliToDecimal(decimalToMilli(row.defaultDose.toFixed(3))),
        unidade: row.unit,
        arquivado: row.archivedAt !== null,
      },
    ]),
  );
}

/** As doses pedidas, com o nome do remédio e a hora de São Paulo, como o usuário a vê. */
export async function snapshotDoses(db: PrismaClient, ids: readonly string[]): Promise<Rows> {
  const rows = await db.medicationDose.findMany({
    where: { id: { in: [...ids] } },
    orderBy: [{ takenAt: "asc" }, { id: "asc" }],
    select: { id: true, takenAt: true, amount: true, reason: true, medication: { select: { id: true, name: true, unit: true } } },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        remedioId: row.medication.id,
        remedio: row.medication.name,
        tomadaEm: toLocalInput(row.takenAt),
        dose: row.amount.toFixed(3),
        unidade: row.medication.unit,
        motivo: row.reason,
      },
    ]),
  );
}

export type DietRecordKind = "dietas" | "alimentos" | "cadastro" | "checkins" | "fases" | "eventos" | "ajustes" | "fotos";

const INTERNAL_DIET_FIELDS = new Set(["userId", "createdAt", "updatedAt", "normalizedLabel", "normalizedName", "fileKey"]);

/** Registros da Dieta (spec 137), pelos ids: datas como o dia, sem o caminho dos arquivos; o texto do PDF só pelo tamanho. */
export async function snapshotDiet(db: PrismaClient, kind: DietRecordKind, ids: readonly string[]): Promise<Rows> {
  const where = { id: { in: [...ids] } };
  const toRows = (rows: ({ id: string } & Row)[]): Rows =>
    new Map(
      rows.map((row) => {
        const shown = Object.entries(row)
          .filter(([field]) => !INTERNAL_DIET_FIELDS.has(field))
          .map(([field, value]): [string, unknown] => {
            if (field === "sourceText") return ["textoDoPdf", value ? `${String(value).length} caracteres` : null];
            return field === "_count" ? ["quantidades", value] : [field, value instanceof Date ? day(value) : value];
          });
        return [row.id, toPlain(Object.fromEntries(shown)) as Row];
      }),
    );

  switch (kind) {
    case "dietas":
      return toRows(await db.dietPlan.findMany({ where, include: { _count: { select: { dayTypes: true, meals: true, items: true, adjustments: true } } } }));
    case "alimentos":
      return toRows(await db.dietMealItem.findMany({ where, select: { id: true, food: true, quantity: true, unit: true, kcal: true, proteinG: true, carbsG: true, fatG: true, referenceSource: true, referenceName: true } }));
    case "cadastro":
      return toRows(await db.dietFood.findMany({ where }));
    case "checkins":
      return toRows(await db.dietCheckIn.findMany({ where, include: { _count: { select: { photos: true } } } }));
    case "fases":
      return toRows(await db.dietPhase.findMany({ where }));
    case "eventos":
      return toRows(await db.dietEvent.findMany({ where }));
    case "ajustes":
      return toRows(await db.dietAdjustment.findMany({ where }));
    case "fotos":
      return toRows(await db.dietPhoto.findMany({ where }));
  }
}

export const MAX_RECEIPT_ROWS = 100;
const MAX_LISTED = MAX_RECEIPT_ROWS;

export type LimitedChanges = Changes & { omitidas?: { incluidas?: number; removidas?: number; alteradas?: number } };

/**
 * Corta cada lista do "antes e depois" em 100 linhas, avisando quantas ficaram de fora: um lote grande
 * não pode estourar o limite da resposta depois de já ter gravado. O que apaga dados não passa disso: as
 * ferramentas destrutivas recusam, antes de gravar, lotes que não caberiam inteiros no recibo (`MAX_RECEIPT_ROWS`).
 */
export function limitChanges(changes: Changes): LimitedChanges {
  const omitted: NonNullable<LimitedChanges["omitidas"]> = {};

  for (const key of ["incluidas", "removidas", "alteradas"] as const) {
    if (changes[key].length > MAX_LISTED) {
      omitted[key] = changes[key].length - MAX_LISTED;
    }
  }

  if (Object.keys(omitted).length === 0) {
    return changes;
  }

  return {
    incluidas: changes.incluidas.slice(0, MAX_LISTED),
    removidas: changes.removidas.slice(0, MAX_LISTED),
    alteradas: changes.alteradas.slice(0, MAX_LISTED),
    omitidas: omitted,
  };
}

// Recebimentos e horas extras (spec 111, fase 3). Os retratos do mês cobrem só o mês tocado (pelo id); os
// pagamentos de horas extras e as regras vão inteiros (são poucos) porque mover ou excluir um mês, ou trocar
// a jornada, mexe neles fora do mês. Quem lê é o cliente da área (`getIncomeDb`), que já conferiu a
// concessão `INCOME`. Nada de caminho do arquivo, hash ou chave de armazenamento dos PDFs sai daqui.

const competenceOnly = (value: Date) => value.toISOString().slice(0, 7);

/** O mês de Recebimentos (competência e saídas); o líquido e as entradas estão nos holerites e nas entradas. */
export async function snapshotIncomeMonth(db: PrismaClient, monthId: string): Promise<Rows> {
  const rows = await db.incomeMonth.findMany({ where: { id: monthId }, select: { id: true, month: true, cardSpend: true, pixSpend: true, mealVoucherSpend: true } });

  return new Map(
    rows.map((row) => [
      row.id,
      toPlain({ id: row.id, competencia: competenceOnly(row.month), cartaoBrl: row.cardSpend, pixBrl: row.pixSpend, vaVrGastoBrl: row.mealVoucherSpend }) as Row,
    ]),
  );
}

/**
 * Chave estável de linhas que o app regrava inteiras a cada edição (os holerites e as entradas do mês saem e
 * voltam com ids novos). Sem isso, um holerite que não mudou apareceria como removido e incluído de novo; com a
 * assinatura (e o número de ocorrências iguais), só o que mudou de verdade vira "alterada", "incluída" ou "removida".
 */
function signatureKeys<T>(rows: readonly T[], signature: (row: T) => string): string[] {
  const seen = new Map<string, number>();

  return rows.map((row) => {
    const sig = signature(row);
    const index = seen.get(sig) ?? 0;
    seen.set(sig, index + 1);
    return `${sig}#${index}`;
  });
}

/** Os holerites do mês, sem o id (a edição os regrava com ids novos), chaveados pela assinatura. */
export async function snapshotIncomePayslips(db: PrismaClient, monthId: string): Promise<Rows> {
  const rows = await db.incomePayslip.findMany({
    where: { incomeMonthId: monthId },
    orderBy: [{ startsOn: "asc" }, { endsOn: "asc" }, { kind: "asc" }, { employer: "asc" }, { grossSalary: "asc" }, { id: "asc" }],
    select: { kind: true, label: true, employer: true, startsOn: true, endsOn: true, grossSalary: true, netSalary: true, prorated: true, taxable: true },
  });
  const keys = signatureKeys(rows, (row) => [row.kind, row.label ?? "", row.employer, day(row.startsOn), day(row.endsOn)].join("|"));

  return new Map(
    rows.map((row, index) => [
      keys[index],
      toPlain({
        tipo: row.kind,
        nome: row.label,
        empresa: row.employer,
        inicio: day(row.startsOn),
        fim: day(row.endsOn),
        brutoBrl: row.grossSalary,
        liquidoBrl: row.netSalary,
        proporcional: row.prorated,
        tributavel: row.taxable,
      }) as Row,
    ]),
  );
}

/** As entradas do mês fora do holerite (VA/VR, FGTS, reembolso...), sem o id e chaveadas pela assinatura. */
export async function snapshotIncomeEntries(db: PrismaClient, monthId: string): Promise<Rows> {
  const rows = await db.incomeEntry.findMany({
    where: { incomeMonthId: monthId },
    orderBy: [{ kind: "asc" }, { label: "asc" }, { amount: "asc" }, { id: "asc" }],
    select: { kind: true, label: true, amount: true },
  });
  const keys = signatureKeys(rows, (row) => `${row.kind}|${row.label ?? ""}`);
  return new Map(rows.map((row, index) => [keys[index], toPlain({ tipo: row.kind, nome: row.label, valorBrl: row.amount }) as Row]));
}

/** Os PDFs anexados ao mês: só o nome e o tamanho (o caminho, o hash e a chave do armazenamento nunca saem). */
export async function snapshotIncomeDocuments(db: PrismaClient, monthId: string): Promise<Rows> {
  const rows = await db.incomeDocument.findMany({ where: { incomeMonthId: monthId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, kind: true, name: true, sizeBytes: true } });
  return new Map(rows.map((row) => [row.id, { id: row.id, tipo: row.kind, nome: row.name, tamanhoBytes: row.sizeBytes }]));
}

/** Os holerites transcritos (spec 131): o cabeçalho e quantas linhas; as linhas saem por consultar_tabela. */
export async function snapshotIncomeStatements(db: PrismaClient, where: Prisma.IncomeStatementWhereInput): Promise<Rows> {
  const rows = await db.incomeStatement.findMany({
    where,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, employer: true, reference: true, earningsTotal: true, deductionsTotal: true, netTotal: true, month: { select: { month: true } }, _count: { select: { lines: true } } },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      toPlain({
        id: row.id,
        competencia: competenceOnly(row.month.month),
        empresa: row.employer,
        referencia: row.reference,
        proventosBrl: row.earningsTotal,
        descontosBrl: row.deductionsTotal,
        liquidoBrl: row.netTotal,
        linhas: row._count.lines,
      }) as Row,
    ]),
  );
}

/** A transcrição das horas do holerite do mês. */
export async function snapshotIncomeHourRecords(db: PrismaClient, monthId: string): Promise<Rows> {
  const rows = await db.incomeHourRecord.findMany({ where: { incomeMonthId: monthId }, orderBy: { kind: "asc" }, select: { id: true, kind: true, paidHours: true, paidAmount: true, note: true } });
  return new Map(rows.map((row) => [row.id, toPlain({ id: row.id, tipo: row.kind, horas: row.paidHours, valorBrl: row.paidAmount, observacao: row.note }) as Row]));
}

/** Os pagamentos de horas extras: um por mês de trabalho e por holerite que pagou (todos, são poucos). */
export async function snapshotOvertimePayments(db: PrismaClient): Promise<Rows> {
  const rows = await db.overtimePayment.findMany({
    orderBy: [{ paymentMonth: "asc" }, { id: "asc" }],
    select: { id: true, paymentMonth: true, hours50: true, hours75: true, hours100: true, note: true, month: { select: { month: true } } },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      toPlain({
        id: row.id,
        mesDeTrabalho: competenceOnly(row.month.month),
        mesDoHolerite: competenceOnly(row.paymentMonth),
        horas50: row.hours50,
        horas75: row.hours75,
        horas100: row.hours100,
        observacao: row.note,
      }) as Row,
    ]),
  );
}

/** Os meses de horas extras declaradas: um só (pelo id) ou todos (a mudança da regra recalcula os importados). */
export async function snapshotOvertimeMonths(db: PrismaClient, monthId?: string): Promise<Rows> {
  const rows = await db.overtimeMonth.findMany({
    where: monthId ? { id: monthId } : {},
    orderBy: { month: "asc" },
    select: {
      id: true,
      month: true,
      startsOn: true,
      endsOn: true,
      source: true,
      weekdayHours: true,
      weekdayBeyondHours: true,
      saturdayHours: true,
      sundayHours: true,
      holidayHours: true,
      shortfallHours: true,
      compensatedHours: true,
      note: true,
    },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      toPlain({
        id: row.id,
        competencia: competenceOnly(row.month),
        inicio: day(row.startsOn),
        fim: day(row.endsOn),
        origem: row.source,
        diaUtilAte2h: row.weekdayHours,
        diaUtilAlem2h: row.weekdayBeyondHours,
        sabado: row.saturdayHours,
        domingo: row.sundayHours,
        feriado: row.holidayHours,
        abaixoDaJornada: row.shortfallHours,
        compensadas: row.compensatedHours,
        observacao: row.note,
      }) as Row,
    ]),
  );
}

/** Os dias da folha de um mês de horas extras (só para mostrar o que sai junto ao excluir o mês). */
export async function snapshotOvertimeDays(db: PrismaClient, monthId: string): Promise<Rows> {
  const rows = await db.overtimeDay.findMany({ where: { overtimeMonthId: monthId }, orderBy: { date: "asc" }, select: { id: true, date: true, hours: true, dayType: true, manualType: true } });
  return new Map(rows.map((row) => [row.id, toPlain({ id: row.id, data: day(row.date), horas: row.hours, tipoDoDia: row.dayType, tipoEscolhidoAMao: row.manualType }) as Row]));
}

/** As versões da regra de horas extras, sem o id (a edição as regrava) e chaveadas pela competência em que valem. */
export async function snapshotOvertimeRules(db: PrismaClient): Promise<Rows> {
  const rows = await db.overtimeRule.findMany({
    orderBy: { effectiveFrom: "asc" },
    select: {
      effectiveFrom: true,
      dailyHours: true,
      weekdayPercent: true,
      weekdayBeyondPercent: true,
      saturdayPercent: true,
      sundayPercent: true,
      holidayPercent: true,
      usualDailyLimit: true,
      exceptionalDailyLimit: true,
      netShortfall: true,
      note: true,
    },
  });

  return new Map(
    rows.map((row) => [
      competenceOnly(row.effectiveFrom),
      toPlain({
        vigenteDesde: competenceOnly(row.effectiveFrom),
        jornadaDiariaHoras: row.dailyHours,
        adicionalDiaUtilPercent: row.weekdayPercent,
        adicionalDiaUtilAlemDe2hPercent: row.weekdayBeyondPercent,
        adicionalSabadoPercent: row.saturdayPercent,
        adicionalDomingoPercent: row.sundayPercent,
        adicionalFeriadoPercent: row.holidayPercent,
        limiteDiarioHabitualHoras: row.usualDailyLimit,
        limiteDiarioExcepcionalHoras: row.exceptionalDailyLimit,
        descontaHorasAbaixoDaJornada: row.netShortfall,
        observacao: row.note,
      }) as Row,
    ]),
  );
}
