import { createHash, timingSafeEqual } from "node:crypto";

// PKCE (RFC 7636) com o método S256, o único aceito (spec 109): o desafio guardado
// com o código é o SHA-256 do verificador, em base64url, e só quem tem o
// verificador troca o código por tokens.

const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9\-_]{43}$/;

export function isValidCodeVerifier(value: string) {
  return VERIFIER.test(value);
}

/** Um SHA-256 em base64url, sem preenchimento, tem sempre 43 caracteres. */
export function isValidCodeChallenge(value: string) {
  return CHALLENGE.test(value);
}

export function challengeFromVerifier(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function verifyPkce(verifier: string, challenge: string) {
  if (!isValidCodeVerifier(verifier) || !isValidCodeChallenge(challenge)) {
    return false;
  }

  const expected = Buffer.from(challengeFromVerifier(verifier));
  const received = Buffer.from(challenge);

  return expected.length === received.length && timingSafeEqual(expected, received);
}
