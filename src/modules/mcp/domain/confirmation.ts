import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Duas etapas nas ferramentas que apagam (spec 111). A primeira chamada não grava: devolve o que seria
// afetado e este código. A segunda, com os mesmos argumentos e o código, executa. O código é assinado e
// sem estado (como o comprovante de ticker): amarra usuário, ferramenta e argumentos, e vence em 10 minutos.

export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
const PURPOSE = "prumo:mcp-confirmation:v1";
const MAX_CODE_LENGTH = 1024;
/** Campo da própria confirmação: fora da conta dos argumentos, senão o código nunca bateria consigo. */
const CONFIRMATION_FIELD = "confirmacao";

export type ConfirmationContext = { userId: string; tool: string; args: unknown };

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }

  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .filter((key) => record[key] !== undefined)
        .map((key) => [key, sortValue(record[key])]),
    );
  }

  return value;
}

/** Texto estável dos argumentos: chaves em ordem, sem `undefined` e sem o campo de confirmação. */
export function canonicalArguments(args: unknown): string {
  const plain = args !== null && typeof args === "object" && !Array.isArray(args) ? { ...(args as Record<string, unknown>) } : args;

  if (plain !== null && typeof plain === "object" && !Array.isArray(plain)) {
    delete (plain as Record<string, unknown>)[CONFIRMATION_FIELD];
  }

  return JSON.stringify(sortValue(plain));
}

function sign(payload: string, secret: string) {
  return createHmac("sha256", secret).update(`${PURPOSE}\n${payload}`).digest();
}

function argumentsHash(args: unknown) {
  return createHash("sha256").update(canonicalArguments(args)).digest("hex");
}

export function createConfirmationCode(context: ConfirmationContext, secret: string | undefined, now = new Date()): string {
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET não está configurado.");
  }

  const payload = Buffer.from(
    JSON.stringify({ v: 1, u: context.userId, t: context.tool, h: argumentsHash(context.args), e: now.getTime() + CONFIRMATION_TTL_MS }),
  ).toString("base64url");

  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}

/** O código serve para esta chamada? Falso para qualquer divergência, vencimento ou lixo. */
export function readConfirmationCode(code: string, context: ConfirmationContext, secret: string | undefined, now = new Date()): boolean {
  if (!secret || code.length === 0 || code.length > MAX_CODE_LENGTH || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(code)) {
    return false;
  }

  const [payload, signature] = code.split(".");
  const expected = sign(payload, secret);
  const supplied = Buffer.from(signature, "base64url");

  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return false;
  }

  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;

    return (
      claims.v === 1 &&
      claims.u === context.userId &&
      claims.t === context.tool &&
      claims.h === argumentsHash(context.args) &&
      typeof claims.e === "number" &&
      claims.e > now.getTime()
    );
  } catch {
    return false;
  }
}
