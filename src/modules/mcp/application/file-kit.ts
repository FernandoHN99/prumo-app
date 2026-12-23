import { z } from "zod";

import { connectionCanWrite } from "@/modules/mcp/application/oauth";
import { ToolInputError, type ToolContext, type ToolOutput } from "@/modules/mcp/application/tool-kit";
import { createUploadGrant, MAX_DIRECT_UPLOAD_BYTES, UPLOAD_GRANT_TTL_MS, type UploadTarget } from "@/modules/mcp/domain/upload-grant";
import { downloadChatFile } from "@/modules/mcp/infrastructure/chat-file";

// O que as ferramentas que recebem arquivo têm em comum (specs 146 e 148). Três caminhos, na mesma ferramenta: o ChatGPT
// troca o anexo da conversa por um endereço temporário (`openai/fileParams`) e o servidor baixa; o assistente que executa
// código manda os bytes para `/api/mcp/arquivos` com um código de 15 minutos; e, se nada disso der, o usuário abre a tela
// pelo link. Quem confere o arquivo e o dono é o mesmo caso de uso da tela.

/** O formato que o ChatGPT exige para um arquivo: estes quatro campos, só os dois primeiros obrigatórios. */
const chatFile = z.object({ download_url: z.string().max(8000), file_id: z.string().max(400), mime_type: z.string().max(200).optional(), file_name: z.string().max(400).optional() });

export type ChatFile = z.infer<typeof chatFile>;

/** Como o arquivo veio na chamada, para o log: só o formato, nunca o endereço nem o nome. */
export function attachmentFormat(value: unknown): "ausente" | "texto" | "recebido" | "invalido" {
  if (value === undefined || value === null) {
    return "ausente";
  }

  if (typeof value === "string") {
    return "texto";
  }

  return chatFile.safeParse(value).success ? "recebido" : "invalido";
}

// Alguns clientes mandam só um texto no lugar do anexo: conta como "não veio", e a resposta ensina os outros caminhos.
export const attachment = (what: string) =>
  chatFile
    .optional()
    .catch(undefined)
    .describe(`${what} anexado pelo usuário na conversa. No ChatGPT, passe o anexo. Se o seu cliente não anexa arquivos a ferramentas, omita: a resposta traz como enviar. Nunca invente um endereço.`);

/** Para onde mandar os bytes, com o código que autoriza só aquele envio. */
export function directUpload({ connectionId, userId, origin }: Pick<ToolContext, "connectionId" | "userId" | "origin">, target: UploadTarget, contentType: string, maxBytes = MAX_DIRECT_UPLOAD_BYTES, issued?: string) {
  // Um código já emitido segue com o prazo dele: repetir a chamada não o renova.
  const code = issued ?? createUploadGrant({ connectionId, userId, target }, process.env.BETTER_AUTH_SECRET);

  return {
    metodo: "PUT",
    endereco: `${origin}/api/mcp/arquivos`,
    cabecalhos: { Authorization: `Bearer ${code}`, "Content-Type": contentType },
    corpo: "os bytes do arquivo, sem base64 nem formulário",
    limite_mb: Math.min(maxBytes, MAX_DIRECT_UPLOAD_BYTES) / 1024 / 1024,
    ...(issued ? {} : { valido_por_minutos: UPLOAD_GRANT_TTL_MS / 60_000 }),
  };
}

/** O que responder quando o arquivo não veio na chamada: nada foi gravado, e como enviar. */
export function uploadInstructions(context: ToolContext, target: UploadTarget, contentType: string, screen: string, maxBytes?: number, issued?: string): ToolOutput {
  return {
    rows: 0,
    payload: {
      ok: false,
      arquivo_recebido: false,
      nada_foi_alterado: true,
      envio_direto: directUpload(context, target, contentType, maxBytes, issued),
      tela: `${context.origin}${screen}`,
      instrucao:
        "O arquivo não veio na chamada. Se você executa código com acesso à rede e tem o arquivo, envie-o por envio_direto (curl --data-binary @arquivo), reduzindo a foto se passar do limite. Senão, ou se o envio falhar, dê ao usuário o link de 'tela' para ele enviar por lá. Não mostre o código ao usuário e não diga que o arquivo foi guardado sem a confirmação do servidor.",
    },
  };
}

/** Baixa o anexo e confere a conexão de novo: ela pode ter sido revogada enquanto o arquivo vinha. */
export async function downloadAttachment(context: ToolContext, address: string, maxBytes: number) {
  const bytes = await downloadChatFile(address, maxBytes);

  if (!(await connectionCanWrite(context.connectionId, context.userId))) {
    throw new ToolInputError("Esta conexão não pode mais gravar. Nada foi guardado.");
  }

  return bytes;
}
