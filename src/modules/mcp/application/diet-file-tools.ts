import { z } from "zod";

import type { PrismaClient } from "@/generated/prisma/client";
import { getDietContext } from "@/modules/diet/application/diet-db";
import { attachPlanFile, savePhoto } from "@/modules/diet/application/diet-editing";
import { dateOnly, dietId, photoFieldsSchema, POSES, type PhotoFieldsInput } from "@/modules/diet/application/diet-input";
import { getDietSummary } from "@/modules/diet/application/get-diet-view";
import { dateToDateOnly } from "@/modules/diet/domain/dates";
import { cleanFileName, MAX_PDF_BYTES, MAX_PHOTO_BYTES } from "@/modules/diet/domain/files";
import { check, inDiet } from "@/modules/mcp/application/diet-tools";
import { attachment, downloadAttachment, uploadInstructions, type ChatFile } from "@/modules/mcp/application/file-kit";
import { ToolInputError, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner } from "@/modules/mcp/application/write-kit";

// Envio de fotos e do PDF da dieta pelo assistente (spec 146). Os caminhos de envio estão em `file-kit.ts`; quem confere o
// tipo pelos bytes, o tamanho e o dono é o mesmo caso de uso da tela.

const sendPhotoInput = z.object({
  requestId: dietId.optional().describe("Para uma foto NOVA: um UUID novo por foto. Repetir a chamada com o mesmo não duplica."),
  id: dietId.optional().describe("Para TROCAR o arquivo de uma foto que já existe: o id dela (diet_photos.id). Os dados que você não enviar ficam como estão."),
  checkInId: dietId.optional().describe("O check-in da foto (diet_check_ins.id). Obrigatório numa foto nova: crie o check-in antes, com salvar_checkin."),
  pose: z.enum(POSES).optional().describe("FRONT (frente), LEFT (perfil esquerdo), BACK (costas), RIGHT (perfil direito) ou OTHER. Obrigatória numa foto nova; na dúvida, pergunte ao usuário."),
  takenOn: dateOnly.optional().describe("Dia da foto, 'AAAA-MM-DD'. Sem ele, o dia do check-in."),
  fasted: z.boolean().nullable().optional().describe("true se foi em jejum; omita se o usuário não disse."),
  notes: z.string().max(40_000).nullable().optional().describe("Observação da foto."),
  arquivo: attachment("A foto (JPEG, PNG, WebP ou HEIC, até 15 MB)"),
});

const PHOTO_FIELDS = ["checkInId", "takenOn", "pose", "fasted", "notes"] as const;

type SendPhotoArgs = z.infer<typeof sendPhotoInput>;

/** Os dados finais da foto, conferidos antes de baixar o arquivo ou autorizar o envio. */
async function photoFields(db: PrismaClient, args: SendPhotoArgs): Promise<PhotoFieldsInput> {
  if ((args.id === undefined) === (args.requestId === undefined)) {
    throw new ToolInputError("Envie um requestId novo (foto nova) ou o id (trocar o arquivo de uma foto), e só um dos dois.");
  }

  const current = args.id ? await db.dietPhoto.findFirst({ where: { id: args.id } }) : null;

  if (args.id && !current) {
    throw new ToolInputError("Foto não encontrada. Veja os ids em resumo_dieta.");
  }

  const checkInId = args.checkInId ?? current?.checkInId ?? null;
  const pose = args.pose ?? current?.pose;

  if (!pose || (!current && !checkInId)) {
    throw new ToolInputError("Numa foto nova, informe checkInId e pose.");
  }

  const checkIn = checkInId ? await db.dietCheckIn.findFirst({ where: { id: checkInId }, select: { date: true } }) : null;

  if (checkInId && !checkIn) {
    throw new ToolInputError("Check-in não encontrado. Veja os ids em resumo_dieta.");
  }

  const id = (args.id ?? args.requestId)!;
  // A tela mostra uma foto por pose: a segunda ficaria escondida.
  const same = checkInId && pose !== "OTHER" ? await db.dietPhoto.findFirst({ where: { checkInId, pose, id: { not: id } }, select: { id: true } }) : null;

  if (same) {
    throw new ToolInputError(`Este check-in já tem uma foto nesta pose (id ${same.id}). Para trocar o arquivo dela, envie esse id no lugar do requestId.`);
  }

  return check(photoFieldsSchema, {
    id,
    checkInId,
    pose,
    takenOn: args.takenOn ?? dateToDateOnly((current?.takenOn ?? checkIn?.date)!),
    fasted: args.fasted === undefined ? (current?.fasted ?? null) : args.fasted,
    notes: args.notes === undefined ? (current?.notes ?? null) : args.notes,
  });
}

const sendPhotoTool: ToolDefinition = {
  name: "enviar_foto_dieta",
  title: "Enviar uma foto de check-in",
  access: "write",
  fileParams: ["arquivo"],
  description:
    "Guarda uma foto de evolução num check-in ou troca o arquivo de uma foto existente. Uma foto por chamada: para as quatro poses, chame quatro vezes. Se o usuário mandou as fotos na conversa junto do relato, salve o check-in e envie as fotos aqui. Se 'arquivo' não puder ser anexado, chame sem ele: a resposta traz um endereço de envio e o link da tela. Para mudar só os dados, use salvar_foto_dieta; para apagar, apagar_da_dieta.",
  schema: sendPhotoInput,
  async run(args: SendPhotoArgs, context) {
    const photo = await asOwner(context, async () => photoFields((await getDietContext()).prisma, args));

    const replace = args.id === undefined ? null : PHOTO_FIELDS.filter((field) => args[field] !== undefined);

    if (!args.arquivo) {
      return uploadInstructions(context, { kind: "foto", replace, photo }, "image/jpeg", photo.checkInId ? `/dieta/check-ins/${photo.checkInId}` : "/dieta/check-ins");
    }

    const bytes = await downloadAttachment(context, args.arquivo.download_url, MAX_PHOTO_BYTES);
    return inDiet(
      context,
      "fotos",
      [photo.id],
      () => savePhoto(photo, bytes, { replace: replace ?? undefined }),
      (result) => ({ message: result.created ? "Foto guardada." : "Foto trocada.", extra: { id: result.id, arquivo_recebido: true } }),
    );
  },
};

const sendPdfInput = z.object({
  planId: dietId.describe("A dieta (diet_plans.id). Cadastre-a antes, com salvar_dieta."),
  nome: z.string().max(300).optional().describe("Nome do arquivo, como 'D28.pdf'."),
  arquivo: attachment("O PDF da dieta (até 10 MB)"),
});

type SendPdfArgs = z.infer<typeof sendPdfInput>;

const pdfName = (args: SendPdfArgs, file: ChatFile | undefined, label: string) => cleanFileName(args.nome ?? file?.file_name ?? `${label}.pdf`);

const sendPdfTool: ToolDefinition = {
  name: "enviar_pdf_dieta",
  title: "Guardar o PDF de uma dieta",
  access: "write",
  fileParams: ["arquivo"],
  description:
    "Guarda o PDF original numa dieta já cadastrada, ou troca o que está lá. Não lê o conteúdo: as refeições entram por salvar_dieta. Se 'arquivo' não puder ser anexado, chame sem ele: a resposta traz um endereço de envio e o link da tela. Para remover só o PDF, use apagar_da_dieta com tipo 'pdf'.",
  schema: sendPdfInput,
  async run(args: SendPdfArgs, context) {
    const { label, screen } = await asOwner(context, async () => {
      const { plans, periods } = await getDietSummary();
      const plan = plans.find((candidate) => candidate.id === args.planId);

      if (!plan) {
        throw new ToolInputError("Dieta não encontrada. Veja os ids em resumo_dieta.");
      }

      const period = periods.find((candidate) => candidate.plans.some((entry) => entry.summary.id === plan.id));
      return { label: plan.label, screen: period ? `/dieta/check-ins/${period.id}` : "/dieta/check-ins" };
    });
    const fileName = pdfName(args, args.arquivo, label);

    if (!args.arquivo) {
      return uploadInstructions(context, { kind: "pdf", planId: args.planId, fileName }, "application/pdf", screen);
    }

    const bytes = await downloadAttachment(context, args.arquivo.download_url, MAX_PDF_BYTES);
    return inDiet(context, "dietas", [args.planId], () => attachPlanFile(args.planId, bytes, fileName), () => ({ message: "PDF guardado.", extra: { arquivo_recebido: true } }));
  },
};

export const DIET_FILE_TOOLS: readonly ToolDefinition[] = [sendPhotoTool, sendPdfTool].map((tool) => ({ ...tool, sensitive: true }));
