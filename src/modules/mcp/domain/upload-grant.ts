import { createHmac, timingSafeEqual } from "node:crypto";

type PhotoField = "checkInId" | "takenOn" | "pose" | "fasted" | "notes";

// Autorização de envio de arquivo (specs 146 e 148): o assistente que não consegue anexar o arquivo à chamada recebe este
// código e manda os bytes por HTTP. Assinado e sem estado, como o código das duas etapas: amarra a conexão, o usuário e
// exatamente o que será gravado (os dados da foto, com o id dela, ou a dieta do PDF), e vence em 15 minutos. Dentro
// do prazo o código pode ser repetido: a foto e o PDF da dieta gravam por cima do mesmo registro; o do holerite aceita outro PDF
// para o mesmo mês. A conexão já podia fazer isso pela ferramenta. Vai no cabeçalho, nunca na URL, para não ficar em histórico nem em log.

export const UPLOAD_GRANT_TTL_MS = 15 * 60 * 1000;
/** O corpo de uma função na Vercel vai até ~4,5 MB. */
export const MAX_DIRECT_UPLOAD_BYTES = 4 * 1024 * 1024;

const PURPOSE = "prumo:mcp-upload:v1";
// A observação da foto (500 caracteres) e o nome do PDF (120) cabem com folga, mesmo com acento e emoji.
const MAX_CODE_LENGTH = 8192;

export type UploadTarget =
  | { kind: "foto"; /** Troca o arquivo de uma foto que precisa existir, mudando só estes campos; nulo numa foto nova. */ replace: PhotoField[] | null; photo: { id: string; checkInId: string | null; takenOn: string; pose: string; fasted: boolean | null; notes: string | null } }
  | { kind: "pdf"; planId: string; fileName: string }
  /** O PDF de um holerite, num mês de Renda já lançado (spec 148). */
  | { kind: "holerite"; monthId: string; fileName: string }
  | TimesheetTarget;

/** A folha de horas (spec 148): sem `stamp`, só lê e mostra; com ele, grava os meses se o arquivo e a prévia forem os mesmos. */
export type TimesheetTarget = { kind: "folha"; fileName: string; months: string[] | null; stamp: string | null };

export type UploadGrant = { connectionId: string; userId: string; target: UploadTarget };

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(`${PURPOSE}\n${payload}`).digest();
}

export function createUploadGrant(grant: UploadGrant, secret: string | undefined, now = new Date()): string {
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET não está configurado.");
  }

  const payload = Buffer.from(JSON.stringify({ v: 1, c: grant.connectionId, u: grant.userId, t: grant.target, e: now.getTime() + UPLOAD_GRANT_TTL_MS })).toString("base64url");
  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}

/** O que o código autoriza, ou nulo para qualquer divergência, vencimento ou lixo. */
export function readUploadGrant(code: string, secret: string | undefined, now = new Date()): UploadGrant | null {
  if (!secret || code.length > MAX_CODE_LENGTH || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(code)) {
    return null;
  }

  const [payload, signature] = code.split(".");
  const expected = sign(payload, secret);
  const supplied = Buffer.from(signature, "base64url");

  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return null;
  }

  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { v?: unknown; c?: unknown; u?: unknown; t?: unknown; e?: unknown };

    if (claims.v !== 1 || typeof claims.c !== "string" || typeof claims.u !== "string" || typeof claims.e !== "number" || claims.e <= now.getTime()) {
      return null;
    }

    // O alvo foi assinado por este servidor: o formato é o de `UploadTarget`. Quem grava valida os campos de novo.
    return { connectionId: claims.c, userId: claims.u, target: claims.t as UploadTarget };
  } catch {
    return null;
  }
}
