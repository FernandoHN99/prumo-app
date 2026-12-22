import { requestOrigin } from "@/modules/mcp/application/origin";
import { connectionStillWrites, receiveUpload } from "@/modules/mcp/application/receive-upload";
import { MAX_DIRECT_UPLOAD_BYTES, readUploadGrant } from "@/modules/mcp/domain/upload-grant";
import { readLimited } from "@/modules/mcp/infrastructure/chat-file";

export const dynamic = "force-dynamic";

class TooBig extends Error {}

const reply = (status: number, mensagem: string) => Response.json({ ok: false, mensagem }, { status, headers: { "cache-control": "no-store" } });
const expired = () => reply(401, "Código de envio inválido ou vencido. Chame a ferramenta de novo para receber outro.");
const tooBig = () => reply(413, `O arquivo passa de ${MAX_DIRECT_UPLOAD_BYTES / 1024 / 1024} MB. Reduza-o e envie de novo.`);

// Envio direto de um arquivo pelo assistente (specs 146 e 148): os bytes no corpo e, no cabeçalho, o código que a ferramenta
// de envio devolveu. Não usa cookie, e o código só serve para aquele destino. Sem CORS:
// não é para páginas de outros sites. Nada do corpo é lido antes de o código e a conexão valerem.
export async function PUT(request: Request) {
  const code = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const grant = code ? readUploadGrant(code, process.env.BETTER_AUTH_SECRET) : null;

  if (!grant || !(await connectionStillWrites(grant))) {
    return expired();
  }

  if (Number(request.headers.get("content-length") ?? 0) > MAX_DIRECT_UPLOAD_BYTES) {
    return tooBig();
  }

  if (!request.body) {
    return reply(400, "Envie os bytes do arquivo no corpo do pedido.");
  }

  let bytes: Uint8Array;

  try {
    bytes = await readLimited(request.body, MAX_DIRECT_UPLOAD_BYTES, () => new TooBig());
  } catch (error) {
    return error instanceof TooBig ? tooBig() : reply(400, "O envio foi interrompido. Tente de novo.");
  }

  // O envio pode demorar: a conexão revogada ou o código vencido no meio dele também não gravam.
  if (!readUploadGrant(code!, process.env.BETTER_AUTH_SECRET) || !(await connectionStillWrites(grant))) {
    return expired();
  }

  const { status, body } = await receiveUpload(grant, bytes, requestOrigin(request) ?? new URL(request.url).origin);
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}
