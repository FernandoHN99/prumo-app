import { z } from "zod";

import type { PrismaClient } from "@/generated/prisma/client";
import { competenceDate } from "@/lib/competence";
import { getIncomeDb } from "@/modules/income/application/income-db";
import { createIncomeMonth, deleteIncomeMonth, removeIncomeDocument, updateIncomeMonth } from "@/modules/income/application/income-editing";
import { deleteIncomeMonthSchema, incomeId, incomeMonthContentFields, statementFields, toIncomeMonthInput, toStatement } from "@/modules/income/application/income-input";
import { changeOvertimeDayTypes, deleteOvertimeMonth, saveOvertimeEntry, saveOvertimeRules } from "@/modules/income/application/overtime-editing";
import { deleteOvertimeMonthSchema, saveOvertimeEntrySchema, saveOvertimeRulesSchema } from "@/modules/income/application/overtime-input";
import { deleteStatement, saveStatement } from "@/modules/income/application/payslip-statements";
import { DAY_TYPES } from "@/modules/income/domain/overtime";
import { statementMismatches } from "@/modules/income/domain/payslip-statement";
import {
  snapshotIncomeDocuments,
  snapshotIncomeEntries,
  snapshotIncomeHourRecords,
  snapshotIncomeMonth,
  snapshotIncomePayslips,
  snapshotIncomeStatements,
  snapshotOvertimeDays,
  snapshotOvertimeMonths,
  snapshotOvertimePayments,
  snapshotOvertimeRules,
  type Changes,
  type Rows,
} from "@/modules/mcp/application/change-report";
import { confirmationField, ToolInputError, type ToolContext, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner, INCOME_SCREENS, refreshScreens, withChanges, writeOutput } from "@/modules/mcp/application/write-kit";

// Ferramentas de escrita de Recebimentos e horas extras (spec 111, fase 3). Cada uma chama a mesma função
// da camada `application/` que a Server Action da tela chama, com o mesmo esquema de entrada
// (`income-input.ts`, `overtime-input.ts`): as regras (período do holerite dentro do mês, mês único,
// horas pagas só de mês declarado, jornada e adicionais) são as da tela. A concessão `INCOME` é conferida
// por `getIncomeDb` antes de qualquer leitura ou gravação, inclusive na primeira etapa das ferramentas que
// apagam. Nenhuma grava direto no banco; enviar o PDF e importar a folha .xlsx ficam em `income-file-tools.ts`
// (a transcrição do holerite, spec 131, é feita pelo Claude com o PDF que o usuário mandar na conversa). Dinheiro em
// reais como texto; competência 'AAAA-MM'; datas 'AAAA-MM-DD'; os ids vêm de consultar_tabela
// (income_months, income_payslips, income_entries, overtime_months, overtime_payments, overtime_rules).

type Readers = Record<string, () => Promise<Rows>>;
type Outcome = { message: string; extra?: Record<string, unknown> };

/** Grava com o "antes e depois" dos retratos pedidos, atualiza as telas e monta a resposta. */
async function inIncome<T>(
  context: ToolContext,
  readers: (db: PrismaClient) => Readers,
  operation: () => Promise<T>,
  describe: (result: T, changes: Record<string, Changes>) => Outcome,
) {
  const { result, changes } = await asOwner(context, async () => {
    // Confere a concessão da área antes de ler ou gravar: sem ela, o pedido é recusado aqui.
    const db = await getIncomeDb();
    return withChanges(readers(db), operation);
  });
  await refreshScreens(INCOME_SCREENS);
  const { message, extra } = describe(result, changes);
  return writeOutput(message, changes, extra);
}

/** Lê para a primeira etapa (sem gravar), com a concessão da área conferida. */
function readingAs<T>(context: ToolContext, read: (db: PrismaClient) => Promise<T>) {
  return asOwner(context, async () => read(await getIncomeDb()));
}

const rowsOf = (rows: Rows) => [...rows.values()];

const monthReaders = (db: PrismaClient, monthId: string): Readers => ({
  mes: () => snapshotIncomeMonth(db, monthId),
  holerites: () => snapshotIncomePayslips(db, monthId),
  entradas: () => snapshotIncomeEntries(db, monthId),
  transcricaoDasHoras: () => snapshotIncomeHourRecords(db, monthId),
  holeritesTranscritos: () => snapshotIncomeStatements(db, { incomeMonthId: monthId }),
  horasExtrasPagas: () => snapshotOvertimePayments(db),
});

// --- Recebimentos --------------------------------------------------------------------

const saveMonthInput = z
  .object({
    ...incomeMonthContentFields,
    overtime: incomeMonthContentFields.overtime.optional(),
    id: incomeId.optional().describe("Id do mês já lançado (income_months.id) para EDITAR. Use este OU requestId."),
    requestId: incomeId.optional().describe("Para LANÇAR um mês novo: UUID novo gerado por você para cada pedido. Use este OU id."),
  })
  .refine((value) => (value.id === undefined) !== (value.requestId === undefined), { message: "Informe id (editar) ou requestId (lançar), só um dos dois." });

type SaveMonthArgs = z.infer<typeof saveMonthInput>;

const saveMonthTool: ToolDefinition = {
  name: "salvar_mes_recebimento",
  title: "Lançar ou editar mês de Renda",
  access: "write",
  description:
    "Lança (requestId) ou edita (id) um mês de Renda, como o 'Lançar mês' da tela: holerites, entradas fora do holerite, saídas do mês e, se quiser, as horas extras que o recebimento pagou. 'month' é a competência 'AAAA-MM' e é única: um mês já lançado só se corrige pelo 'id' (income_months.id). NÃO mexe em PDFs anexados nem nos holerites transcritos linha a linha (salvar_holerite_detalhado). " +
    "Valores em reais como texto ('8500.00' ou '8.500,00'). Saídas: cardSpend, pixSpend e mealVoucherSpend podem ser negativas (estorno) e '' significa não lançado. " +
    "payslips: cada holerite tem kind (SALARY, VACATION, THIRTEENTH ou PROFIT_SHARING, como o formulário; OTHER exige label), employer, startsOn e endsOn ('AAAA-MM-DD', dentro do mês), gross (bruto do mês cheio, maior que zero), net (líquido do holerite; '0' quando está em outra linha), prorated (renda proporcional aos dias) e taxable (entra na renda tributável do limite do PGBL; 13º e PLR costumam ficar false). " +
    "entries: renda fora do holerite, sempre positiva: kind MEAL_VOUCHER (VA/VR), FGTS_BIRTHDAY (saque-aniversário do FGTS), REIMBURSEMENT (reembolso), SALE (venda), GIFT (presente) ou OTHER (exige label), com amount. " +
    "ATENÇÃO ao editar: envie a lista INTEIRA de payslips e de entries; o que não vier é removido (as horas pagas só mudam se vier 'overtime'). Leia antes o mês com consultar_tabela (income_months, income_payslips, income_entries). " +
    "overtime (opcional): omita ou envie null para deixar as horas pagas como estão; com {allocations: [{workMonth: 'AAAA-MM', lines: [{kind: 'OVERTIME_50' | 'OVERTIME_75' | 'OVERTIME_100', hours: '9' | '9,5' | '9:30'}]}], hourRecords: [{kind: 'NORMAL' | 'OVERTIME_50' | 'OVERTIME_75' | 'OVERTIME_100', hours: centésimos de hora inteiros (900 = 9 h), amountCents: centavos inteiros (123456 = R$ 1.234,56)}]} a distribuição deste recebimento troca inteira. Cada workMonth precisa ter horas extras declaradas (salvar_hora_extra) e não pode ser posterior ao mês do recebimento. " +
    "Mudar 'month' de um mês editado leva junto as horas pagas por ele. 'requestId': gere um UUID novo para cada pedido do usuário; repetir a chamada com o MESMO requestId não duplica.",
  schema: saveMonthInput,
  async run(args: SaveMonthArgs, context) {
    const input = toIncomeMonthInput(args);
    const monthId = (args.id ?? args.requestId) as string;

    return inIncome(
      context,
      (db) => monthReaders(db, monthId),
      async () => {
        if (args.id) {
          await updateIncomeMonth(args.id, input);
          return { repeated: false };
        }

        return createIncomeMonth({ ...input, requestId: monthId });
      },
      (result) =>
        args.id
          ? { message: "Mês salvo.", extra: { mesId: monthId } }
          : result.repeated
            ? { message: "Este mês já tinha sido lançado (mesmo requestId): nada foi gravado de novo.", extra: { mesId: monthId, repetido: true } }
            : { message: "Mês lançado.", extra: { mesId: monthId, repetido: false } },
    );
  },
};

const deleteMonthInput = deleteIncomeMonthSchema.extend({ confirmacao: confirmationField });
type DeleteMonthArgs = z.infer<typeof deleteMonthInput>;

const deleteMonthTool: ToolDefinition = {
  name: "apagar_mes_recebimento",
  title: "Apagar mês de Renda",
  access: "write",
  destructive: true,
  description:
    "Apaga um mês de Renda ('id' é income_months.id) com os holerites, as entradas, os holerites transcritos linha a linha, a transcrição das horas e as horas extras que ele pagou; os PDFs anexados saem do armazenamento e NÃO voltam. Duas etapas: a primeira chamada não grava e devolve o resumo (inclusive os PDFs) e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos argumentos e confirmacao=<código>. Para reverter (menos os PDFs), relance o mês com os valores de 'antes'; as linhas dos holerites transcritos não vêm em 'antes': leia-as antes de apagar (income_statement_lines) se for regravá-las.",
  schema: deleteMonthInput,
  async preview(args: DeleteMonthArgs, context) {
    const found = await readingAs(context, async (db) => {
      const month = rowsOf(await snapshotIncomeMonth(db, args.id))[0];
      const competence = month ? String(month.competencia) : null;
      return {
        month,
        payslips: rowsOf(await snapshotIncomePayslips(db, args.id)),
        entries: rowsOf(await snapshotIncomeEntries(db, args.id)),
        hourRecords: rowsOf(await snapshotIncomeHourRecords(db, args.id)),
        documents: rowsOf(await snapshotIncomeDocuments(db, args.id)),
        statements: rowsOf(await snapshotIncomeStatements(db, { incomeMonthId: args.id })),
        payments: rowsOf(await snapshotOvertimePayments(db)).filter((payment) => payment.mesDoHolerite === competence),
      };
    });

    if (!found.month) {
      throw new ToolInputError("Mês não encontrado. Confira o id com consultar_tabela (income_months).");
    }

    return {
      resumo: {
        acao: "Apagar o mês de Renda com tudo o que depende dele",
        mes: found.month,
        holerites: found.payslips,
        entradas: found.entries,
        linhasDaTranscricaoDasHoras: found.hourRecords.length,
        holeritesTranscritos: found.statements,
        horasExtrasPagasQueSaemJuntas: found.payments,
        pdfsAnexados: found.documents,
        ...(found.documents.length > 0 ? { aviso: "Os PDFs anexados são apagados do armazenamento e não podem ser recuperados." } : {}),
      },
    };
  },
  async run(args: DeleteMonthArgs, context) {
    return inIncome(
      context,
      (db) => ({ ...monthReaders(db, args.id), pdfsAnexados: () => snapshotIncomeDocuments(db, args.id) }),
      () => deleteIncomeMonth(args.id),
      (_result, changes) => ({
        message: "Mês excluído.",
        extra: { pdfsApagadosDoArmazenamento: changes.pdfsAnexados?.removidas.length ?? 0 },
      }),
    );
  },
};

const deleteDocumentInput = z.object({
  mesId: incomeId.describe("Id do mês de Renda (income_months.id)."),
  documentoId: incomeId.describe("Id do PDF (income_documents.id)."),
  confirmacao: confirmationField,
});
type DeleteDocumentArgs = z.infer<typeof deleteDocumentInput>;

const deleteDocumentTool: ToolDefinition = {
  name: "apagar_pdf_holerite",
  title: "Apagar o PDF de um holerite",
  access: "write",
  destructive: true,
  description:
    "Apaga só um PDF anexado a um mês de Renda; o mês, os holerites, as entradas e a transcrição linha a linha ficam. O arquivo sai do armazenamento e NÃO volta. Duas etapas: a primeira chamada não grava e devolve o resumo e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos argumentos e confirmacao=<código>.",
  schema: deleteDocumentInput,
  async preview(args: DeleteDocumentArgs, context) {
    const { month, document } = await readingAs(context, async (db) => ({
      month: rowsOf(await snapshotIncomeMonth(db, args.mesId))[0],
      document: (await snapshotIncomeDocuments(db, args.mesId)).get(args.documentoId),
    }));

    if (!month || !document) {
      throw new ToolInputError("PDF não encontrado neste mês. Confira os ids com consultar_tabela (income_months, income_documents).");
    }

    return { resumo: { acao: "Apagar o PDF anexado ao mês", competencia: month.competencia, pdf: document, aviso: "O arquivo é apagado do armazenamento e não pode ser recuperado." } };
  },
  async run(args: DeleteDocumentArgs, context) {
    return inIncome(
      context,
      (db) => ({ pdfsAnexados: () => snapshotIncomeDocuments(db, args.mesId) }),
      () => removeIncomeDocument(args.mesId, args.documentoId),
      () => ({ message: "PDF removido do mês, que continua lançado." }),
    );
  },
};

// --- Holerite linha a linha (spec 131) -----------------------------------------------

const saveStatementInput = z.object({
  month: incomeMonthContentFields.month.describe("Competência 'AAAA-MM' de um mês JÁ lançado em Renda."),
  requestId: incomeId.describe("UUID novo gerado por você para cada holerite; repetir o MESMO não grava de novo."),
  ...statementFields,
});

const saveStatementTool: ToolDefinition = {
  name: "salvar_holerite_detalhado",
  title: "Guardar holerite linha a linha",
  access: "write",
  description:
    "Guarda a transcrição de um holerite num mês já lançado, a partir do PDF ou da imagem que o usuário mandou na conversa. É só consulta: NÃO altera entradas, bruto, líquido nem Previdência do mês (para isso use salvar_mes_recebimento). " +
    "Transcreva só o que está impresso, sem somar, corrigir ou inventar. lines (de cima para baixo, até 80): code (ou null), description, quantity (referência como impressa, ou null), amount em reais como texto ('1.234,56' ou '1234.56') e column: EARNING (proventos), DEDUCTION (descontos) ou INFORMATIVE (bases de cálculo, FGTS, o que não soma). " +
    "earningsTotal, deductionsTotal e netTotal são os totais impressos; employer, reference (mês como impresso), paymentDate ('AAAA-MM-DD') e sourceName (nome do arquivo) são opcionais. " +
    "NUNCA envie nome da pessoa, CPF, matrícula, banco, agência ou conta. O mesmo holerite (mesmos totais e valores) no mesmo mês substitui o anterior; para corrigir valores de um já gravado, grave o certo e apague o antigo com apagar_holerite_detalhado. Se a resposta trouxer 'avisos' de soma que não bate, confira a transcrição com o usuário. Linhas gravadas: consultar_tabela em income_statements e income_statement_lines.",
  schema: saveStatementInput,
  async run(args: z.infer<typeof saveStatementInput>, context) {
    const { month, requestId, ...data } = args;
    const statement = toStatement(data);

    return inIncome(
      context,
      (db) => ({ holeritesTranscritos: () => snapshotIncomeStatements(db, { month: { month: competenceDate(month) } }) }),
      () => saveStatement(month, statement, requestId),
      (result) => {
        const warnings = statementMismatches(statement);
        return {
          message: result.repeated
            ? "Este holerite já tinha sido guardado (mesmo requestId): nada foi gravado de novo."
            : result.replaced > 0
              ? "Holerite guardado no lugar do anterior."
              : "Holerite guardado.",
          extra: { holeriteId: result.id, repetido: result.repeated, ...(warnings.length > 0 ? { avisos: warnings } : {}) },
        };
      },
    );
  },
};

const deleteStatementInput = z.object({ id: incomeId, confirmacao: confirmationField });
type DeleteStatementArgs = z.infer<typeof deleteStatementInput>;

const deleteStatementTool: ToolDefinition = {
  name: "apagar_holerite_detalhado",
  title: "Apagar holerite linha a linha",
  access: "write",
  destructive: true,
  description:
    "Apaga a transcrição de um holerite ('id' é income_statements.id) com as linhas dela; o mês, os valores e o PDF anexado ficam. Duas etapas: a primeira chamada não grava e devolve o resumo e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos argumentos e confirmacao=<código>.",
  schema: deleteStatementInput,
  async preview(args: DeleteStatementArgs, context) {
    const found = rowsOf(await readingAs(context, (db) => snapshotIncomeStatements(db, { id: args.id })))[0];

    if (!found) {
      throw new ToolInputError("Holerite não encontrado. Confira o id com consultar_tabela (income_statements).");
    }

    return { resumo: { acao: "Apagar o holerite linha a linha", holerite: found } };
  },
  async run(args: DeleteStatementArgs, context) {
    return inIncome(
      context,
      (db) => ({ holeritesTranscritos: () => snapshotIncomeStatements(db, { id: args.id }) }),
      () => deleteStatement(args.id),
      () => ({ message: "Holerite apagado." }),
    );
  },
};

// --- Horas extras --------------------------------------------------------------------

const overtimeEntryInput = saveOvertimeEntrySchema.omit({ attached: true, payments: true, dayTypes: true });
type OvertimeEntryArgs = z.infer<typeof overtimeEntryInput>;

const overtimeReaders = (db: PrismaClient, monthId: string): Readers => ({
  meses: () => snapshotOvertimeMonths(db, monthId),
  diasDaFolha: () => snapshotOvertimeDays(db, monthId),
  pagamentos: () => snapshotOvertimePayments(db),
});

const saveOvertimeEntryTool: ToolDefinition = {
  name: "salvar_hora_extra",
  title: "Declarar horas extras do mês",
  access: "write",
  description:
    "Declara (ou corrige) as horas extras de um mês de trabalho, como o formulário das Horas extras. 'month' é a competência de TRABALHO 'AAAA-MM'; 'startsOn' e 'endsOn' ('AAAA-MM-DD') são o período da folha: até 45 dias e terminando nesse mês. Horas como texto ('9', '9,5' ou '9:30', de 0 a 744): weekday (dia útil até 2 h por dia), weekdayBeyond (dia útil além de 2 h), saturday, sunday, holiday e compensated (compensadas com folga; não pode passar do total de extras). 'note' é opcional (null se não houver). " +
    "Um mês já declarado só se corrige pelo 'id' dele (overtime_months.id); sem 'id', um mês existente é recusado. 'requestId': gere um UUID novo para cada pedido; repetir o MESMO requestId não grava de novo (nem desfaz uma correção feita depois pelo id). Um mês importado de folha .xlsx vira 'declarado à mão' quando as horas deixam de bater com a folha. Não registra pagamento: quem registra as horas pagas é o recebimento (salvar_mes_recebimento, campo overtime).",
  schema: overtimeEntryInput,
  async run(args: OvertimeEntryArgs, context) {
    const { weekday, weekdayBeyond, saturday, sunday, holiday, ...data } = args;
    const monthId = args.id ?? args.requestId;

    return inIncome(
      context,
      (db) => ({ meses: () => snapshotOvertimeMonths(db, monthId) }),
      async () => {
        // Declarar com um requestId que já é de um mês é repetição do pedido: não grava de novo. A função da tela trata
        // "mesmo id" como atualização (a folha anexada depende disso), e uma repetição atrasada desfaria uma correção
        // feita depois pelo id.
        if (!args.id && (await (await getIncomeDb()).overtimeMonth.count({ where: { id: args.requestId } })) > 0) {
          return { monthId: args.requestId, repeated: true };
        }

        const saved = await saveOvertimeEntry({ ...data, attached: false, dayTypes: [], totals: { weekday, weekdayBeyond, saturday, sunday, holiday } });
        return { monthId: saved.monthId, repeated: false };
      },
      (result) =>
        result.repeated
          ? { message: "Este mês já tinha sido declarado (mesmo requestId): nada foi gravado de novo. Para corrigir, use o id dele.", extra: { mesId: result.monthId, repetido: true } }
          : { message: args.id ? "Mês salvo." : "Horas lançadas.", extra: { mesId: result.monthId, repetido: false } },
    );
  },
};

const dayTypesInput = z.object({
  id: incomeId.describe("Id do mês de horas extras (overtime_months.id)."),
  dias: z
    .array(z.object({ dayId: incomeId.describe("Id do dia (overtime_days.id)."), dayType: z.enum(DAY_TYPES) }))
    .min(1)
    .max(62)
    .refine((days) => new Set(days.map((day) => day.dayId)).size === days.length, "o mesmo dia aparece mais de uma vez"),
});
type DayTypesArgs = z.infer<typeof dayTypesInput>;

const saveDayTypesTool: ToolDefinition = {
  name: "corrigir_dias_folha",
  title: "Corrigir o tipo de dias da folha",
  access: "write",
  description:
    "Troca o tipo de dias de uma folha de horas já importada: WORKDAY (dia útil), SATURDAY, SUNDAY ou HOLIDAY (feriado). Envie só os dias que mudam. As horas do mês são REFEITAS pela folha, com a jornada da regra: se o usuário tinha digitado horas diferentes das da folha, elas são substituídas (o antes e depois mostra). Compensadas, nota e pagamentos ficam. Os ids dos dias vêm de resumo_horas_extras com 'mes', ou de consultar_tabela (overtime_days). Mês declarado à mão, sem folha, não tem dias: use salvar_hora_extra.",
  schema: dayTypesInput,
  async run(args: DayTypesArgs, context) {
    return inIncome(
      context,
      (db) => ({ meses: () => snapshotOvertimeMonths(db, args.id), diasDaFolha: () => snapshotOvertimeDays(db, args.id) }),
      () => changeOvertimeDayTypes(args.id, args.dias),
      () => ({ message: "Dias corrigidos e horas do mês refeitas pela folha." }),
    );
  },
};

const deleteOvertimeInput = deleteOvertimeMonthSchema.extend({ confirmacao: confirmationField });
type DeleteOvertimeArgs = z.infer<typeof deleteOvertimeInput>;

const deleteOvertimeTool: ToolDefinition = {
  name: "apagar_horas_extras_mes",
  title: "Apagar mês de horas extras",
  access: "write",
  destructive: true,
  description:
    "Apaga um mês de trabalho das horas extras ('id' é overtime_months.id) com os dias da folha e os pagamentos registrados nos recebimentos. Duas etapas: a primeira chamada não grava e devolve o resumo e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos argumentos e confirmacao=<código>. Para reverter, declare o mês de novo (salvar_hora_extra) e refaça os pagamentos pelo recebimento, com os valores de 'antes'.",
  schema: deleteOvertimeInput,
  async preview(args: DeleteOvertimeArgs, context) {
    const found = await readingAs(context, async (db) => {
      const month = rowsOf(await snapshotOvertimeMonths(db, args.id))[0];
      const competence = month ? String(month.competencia) : null;
      return {
        month,
        days: rowsOf(await snapshotOvertimeDays(db, args.id)).length,
        payments: rowsOf(await snapshotOvertimePayments(db)).filter((payment) => payment.mesDeTrabalho === competence),
      };
    });

    if (!found.month) {
      throw new ToolInputError("Mês não encontrado. Confira o id com consultar_tabela (overtime_months).");
    }

    return {
      resumo: {
        acao: "Apagar o mês de horas extras com os dias da folha e os pagamentos dele",
        mes: found.month,
        diasDaFolhaQueSaemJuntos: found.days,
        pagamentosQueSaemJuntos: found.payments,
      },
    };
  },
  async run(args: DeleteOvertimeArgs, context) {
    return inIncome(
      context,
      (db) => overtimeReaders(db, args.id),
      () => deleteOvertimeMonth(args.id),
      () => ({ message: "Mês de horas extras excluído." }),
    );
  },
};

const saveRulesTool: ToolDefinition = {
  name: "salvar_regras_horas_extras",
  title: "Salvar regras das horas extras",
  access: "write",
  description:
    "SUBSTITUI todas as versões da regra das horas extras (jornada, adicionais e limites) e recalcula os meses importados de folha, porque a jornada pode ter mudado. Envie a lista INTEIRA em 'rules' (leia antes com consultar_tabela, overtime_rules): o que não vier é removido. Cada versão: effectiveFrom ('AAAA-MM', única na lista), dailyHours (jornada diária, '1' a '12', texto como '8' ou '8,5'), os adicionais em porcentagem inteira de 0 a 300 (weekdayPercent, weekdayBeyondPercent, saturdayPercent, sundayPercent, holidayPercent), usualDailyLimit e exceptionalDailyLimit (limites diários, '' = desconhecido; o excepcional não fica abaixo do habitual), netShortfall (desconta das extras as horas abaixo da jornada) e note (ou null).",
  schema: saveOvertimeRulesSchema,
  async run(args: z.infer<typeof saveOvertimeRulesSchema>, context) {
    return inIncome(
      context,
      (db) => ({ regras: () => snapshotOvertimeRules(db), meses: () => snapshotOvertimeMonths(db) }),
      () => saveOvertimeRules(args.rules),
      (_result, changes) => ({
        message: "Regras salvas.",
        extra: { mesesRecalculados: changes.meses ? changes.meses.alteradas.length : 0 },
      }),
    );
  },
};

export const INCOME_WRITE_TOOLS: readonly ToolDefinition[] = [saveMonthTool, deleteMonthTool, saveStatementTool, deleteStatementTool, saveOvertimeEntryTool, deleteOvertimeTool, saveRulesTool, saveDayTypesTool, deleteDocumentTool];
