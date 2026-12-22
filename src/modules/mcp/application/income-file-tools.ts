import { z } from "zod";

import { isCompetence } from "@/lib/competence";
import { assertModuleAccess } from "@/modules/access/application/module-access";
import { cleanFileName, MAX_PAYSLIP_PDF_BYTES } from "@/modules/income/application/income-documents";
import { attachIncomeDocument } from "@/modules/income/application/income-editing";
import { getIncomeDb } from "@/modules/income/application/income-db";
import { incomeId } from "@/modules/income/application/income-input";
import { snapshotIncomeDocuments } from "@/modules/mcp/application/change-report";
import { attachment, directUpload, downloadAttachment, uploadInstructions } from "@/modules/mcp/application/file-kit";
import { MAX_TIMESHEET_BYTES, receiveTimesheet } from "@/modules/mcp/application/timesheet-upload";
import { ToolInputError, type ToolContext, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner, INCOME_SCREENS, refreshScreens, withChanges, writeOutput } from "@/modules/mcp/application/write-kit";
import { createUploadGrant, readUploadGrant, UPLOAD_GRANT_TTL_MS, type TimesheetTarget } from "@/modules/mcp/domain/upload-grant";

// Os dois arquivos de Renda pelo assistente (spec 148): o PDF do holerite e a folha de horas. Os caminhos de envio são os
// da Dieta (`file-kit.ts`), e as regras, as das telas.

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const payslipInput = z.object({
  mesId: incomeId.describe("O mês de Renda já lançado (income_months.id). Lance-o antes, com salvar_mes_recebimento."),
  nome: z.string().max(300).optional().describe("Nome do arquivo, como 'holerite-marco.pdf'."),
  arquivo: attachment("O PDF do holerite (até 2 MB)"),
});
type PayslipArgs = z.infer<typeof payslipInput>;

/** Guarda o PDF e conta o que mudou; o mesmo no anexo e no envio direto. */
export async function receivePayslip(monthId: string, bytes: Uint8Array, fileName: string) {
  const db = await getIncomeDb();
  const { result, changes } = await withChanges({ pdfsAnexados: () => snapshotIncomeDocuments(db, monthId) }, () => attachIncomeDocument(monthId, bytes, fileName));
  return writeOutput(result.repeated ? "Este PDF já estava no mês: nada mudou." : "PDF guardado no mês.", changes, { arquivo_recebido: true, documentoId: result.id });
}

const sendPayslipTool: ToolDefinition = {
  name: "enviar_pdf_holerite",
  title: "Guardar o PDF de um holerite",
  access: "write",
  sensitive: true,
  fileParams: ["arquivo"],
  description:
    "Guarda o PDF original de um holerite num mês de Renda já lançado; um mês pode ter mais de um PDF, e o mesmo arquivo não entra duas vezes. Não lê o conteúdo: os valores entram por salvar_mes_recebimento, e o linha a linha por salvar_holerite_detalhado. Se 'arquivo' não puder ser anexado, chame sem ele: a resposta traz um endereço de envio e o link da tela. Para apagar, use apagar_pdf_holerite.",
  schema: payslipInput,
  async run(args: PayslipArgs, context) {
    const month = await asOwner(context, async () => {
      await assertModuleAccess("INCOME");
      return context.db.incomeMonth.findFirst({ where: { id: args.mesId }, select: { id: true } });
    });

    if (!month) {
      throw new ToolInputError("Mês não encontrado. Confira o id com consultar_tabela (income_months).");
    }

    const fileName = cleanFileName(args.nome ?? args.arquivo?.file_name);

    if (!args.arquivo) {
      return uploadInstructions(context, { kind: "holerite", monthId: args.mesId, fileName }, "application/pdf", "/recebimentos", MAX_PAYSLIP_PDF_BYTES);
    }

    const bytes = await downloadAttachment(context, args.arquivo.download_url, MAX_PAYSLIP_PDF_BYTES);
    const output = await asOwner(context, () => receivePayslip(args.mesId, bytes, fileName));
    await refreshScreens(INCOME_SCREENS);
    return output;
  },
};

const timesheetInput = z.object({
  meses: z.array(z.string().refine(isCompetence, "competência 'AAAA-MM'")).min(1).max(24).optional().describe("Só os meses de trabalho que o usuário quer gravar. Sem ele, todos os novos e os que mudaram."),
  nome: z.string().max(300).optional().describe("Nome do arquivo, como 'horas-marco.xlsx'."),
  arquivo: attachment("A folha de horas .xlsx (até 3 MB)"),
  confirmacao: z.string().max(8192).optional().describe("Só na segunda etapa: o codigo_de_confirmacao do resumo, depois do 'sim' do usuário. Envie o mesmo arquivo outra vez."),
});
type TimesheetArgs = z.infer<typeof timesheetInput>;

/** O que o código da primeira etapa autoriza, se for desta conexão e de uma folha já resumida. */
function confirmedTarget(code: string, context: ToolContext): TimesheetTarget {
  const grant = readUploadGrant(code, process.env.BETTER_AUTH_SECRET);

  if (!grant || grant.userId !== context.userId || grant.connectionId !== context.connectionId || grant.target.kind !== "folha" || grant.target.stamp === null) {
    throw new ToolInputError("Código de confirmação inválido ou vencido. Chame sem 'confirmacao' para receber um resumo e um código novo.");
  }

  return grant.target;
}

/** A resposta da primeira etapa, igual no anexo e no envio direto. */
export function timesheetPreview(context: Pick<ToolContext, "connectionId" | "userId" | "origin">, result: { next: TimesheetTarget | null; resumo: Record<string, unknown> }) {
  if (!result.next) {
    return { ok: true, nada_foi_alterado: true, resumo: result.resumo, instrucao: "Não há mês para gravar: veja a situação de cada um e os erros no resumo." };
  }

  const code = createUploadGrant({ connectionId: context.connectionId, userId: context.userId, target: result.next }, process.env.BETTER_AUTH_SECRET);

  return {
    ok: true,
    confirmacao_necessaria: true,
    nada_foi_alterado: true,
    resumo: result.resumo,
    codigo_de_confirmacao: code,
    valido_por_minutos: UPLOAD_GRANT_TTL_MS / 60_000,
    envio_direto: directUpload(context, result.next, XLSX, MAX_TIMESHEET_BYTES, code),
    instrucao:
      "Mostre o resumo ao usuário. Só se ele confirmar, envie o MESMO arquivo de novo: pelo anexo, chamando importar_folha_horas com confirmacao igual ao codigo_de_confirmacao; ou por este envio_direto, que já leva o código.",
  };
}

const importTimesheetTool: ToolDefinition = {
  name: "importar_folha_horas",
  title: "Importar a folha de horas",
  access: "write",
  sensitive: true,
  // Troca os dias e as horas dos meses da folha. As duas etapas são próprias: o código cobre o conteúdo do arquivo, e não o
  // endereço do anexo, que muda a cada chamada.
  destructive: true,
  requiresConfirmation: () => false,
  fileParams: ["arquivo"],
  description:
    "Importa a folha de horas .xlsx (um mês, ou o arquivo de controle com várias abas), como na tela Horas extras. DUAS ETAPAS: a primeira lê o arquivo e NÃO grava; devolve cada mês com as horas, os avisos e um codigo_de_confirmacao. Mostre o resumo ao usuário e, só depois do 'sim', envie o mesmo arquivo com confirmacao=<código>. O mês que já existe tem os dias e as horas trocados pelos da folha, inclusive horas digitadas à mão; ficam as compensadas (até o total da folha), a nota, os pagamentos e o tipo dos dias corrigidos à mão. Um arquivo por chamada. Sem poder anexar, chame sem 'arquivo': a resposta traz um endereço de envio e o link da tela.",
  schema: timesheetInput,
  async run(args: TimesheetArgs, context) {
    await asOwner(context, () => assertModuleAccess("INCOME"));
    const target: TimesheetTarget = args.confirmacao
      ? confirmedTarget(args.confirmacao, context)
      : { kind: "folha", fileName: cleanFileName(args.nome || args.arquivo?.file_name || "folha.xlsx"), months: args.meses ?? null, stamp: null };

    if (args.confirmacao && args.meses && [...args.meses].sort().join() !== [...(target.months ?? [])].sort().join()) {
      throw new ToolInputError("Os meses são outros que os do resumo. Chame sem 'confirmacao' para receber um resumo novo.");
    }

    if (!args.arquivo) {
      return uploadInstructions(context, target, XLSX, "/recebimentos/horas-extras", MAX_TIMESHEET_BYTES, args.confirmacao);
    }

    const bytes = await downloadAttachment(context, args.arquivo.download_url, MAX_TIMESHEET_BYTES);
    const result = await asOwner(context, () => receiveTimesheet(target, bytes));

    if (result.step === "preview") {
      return { rows: 0, stage: "previa", payload: timesheetPreview(context, result) };
    }

    await refreshScreens(INCOME_SCREENS);
    return writeOutput("Folha importada.", result.changes, { meses_gravados: result.months });
  },
};

export const INCOME_FILE_TOOLS: readonly ToolDefinition[] = [sendPayslipTool, importTimesheetTool];
