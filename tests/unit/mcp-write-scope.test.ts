import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canonicalArguments,
  CONFIRMATION_TTL_MS,
  createConfirmationCode,
  readConfirmationCode,
} from "@/modules/mcp/domain/confirmation";
import { grantedScope, resolveScope, scopeAllows } from "@/modules/mcp/domain/tokens";

// Spec 111: escopo de escrita e código de confirmação das ferramentas que apagam.

const SECRET = "segredo-de-teste-com-mais-de-32-caracteres!!";
const USER = "00000000-0000-4000-8000-000000000001";
const OTHER_USER = "00000000-0000-4000-8000-000000000002";
const NOW = new Date("2026-11-11T12:00:00Z");

test("escopo pedido: leitura e escrita valem; escrita inclui a leitura; o resto é recusado", () => {
  assert.equal(resolveScope(undefined), "leitura");
  assert.equal(resolveScope(""), "leitura");
  assert.equal(resolveScope("leitura"), "leitura");
  assert.equal(resolveScope("leitura leitura"), "leitura");
  assert.equal(resolveScope("escrita"), "leitura escrita");
  assert.equal(resolveScope("leitura escrita"), "leitura escrita");
  assert.equal(resolveScope("escrita  leitura"), "leitura escrita");
  assert.equal(resolveScope("admin"), null);
  assert.equal(resolveScope("leitura admin"), null);
});

test("escopo concedido: sem a caixa de escrita marcada, fica só a leitura", () => {
  assert.equal(grantedScope("leitura escrita", true), "leitura escrita");
  assert.equal(grantedScope("leitura escrita", false), "leitura");
  // A tela nunca amplia o que o cliente pediu.
  assert.equal(grantedScope("leitura", true), "leitura");
  assert.equal(grantedScope("leitura", false), "leitura");
});

test("scopeAllows: conexões antigas (só 'leitura') não escrevem; 'escrita' lê e escreve", () => {
  assert.equal(scopeAllows("leitura", "leitura"), true);
  assert.equal(scopeAllows("leitura", "escrita"), false);
  assert.equal(scopeAllows("leitura escrita", "leitura"), true);
  assert.equal(scopeAllows("leitura escrita", "escrita"), true);
  assert.equal(scopeAllows("escrita", "leitura"), false, "a escrita sozinha, sem 'leitura', não é um valor emitido");
  assert.equal(scopeAllows("", "leitura"), false);
  assert.equal(scopeAllows("leitura-extra", "leitura"), false);
});

test("argumentos canônicos: a ordem das chaves não muda; undefined e o campo de confirmação saem", () => {
  const a = canonicalArguments({ b: 1, a: { y: 2, x: [3, { n: 1, m: 2 }] }, confirmacao: "xyz", z: undefined });
  const b = canonicalArguments({ a: { x: [3, { m: 2, n: 1 }], y: 2 }, b: 1 });
  assert.equal(a, b);
  assert.notEqual(a, canonicalArguments({ a: { x: [3, { m: 2, n: 1 }], y: 2 }, b: 2 }));
});

test("código de confirmação: vale para os mesmos argumentos, usuário e ferramenta", () => {
  const args = { positionId: "p1", monthId: "m1" };
  const code = createConfirmationCode({ userId: USER, tool: "remover_posicao", args }, SECRET, NOW);
  assert.equal(readConfirmationCode(code, { userId: USER, tool: "remover_posicao", args }, SECRET, NOW), true);
  // Ordem das chaves e o próprio campo de confirmação não contam.
  assert.equal(
    readConfirmationCode(code, { userId: USER, tool: "remover_posicao", args: { monthId: "m1", positionId: "p1", confirmacao: code } }, SECRET, NOW),
    true,
  );
});

test("código de confirmação: outro argumento, ferramenta ou usuário não o aceitam", () => {
  const args = { positionId: "p1", monthId: "m1" };
  const code = createConfirmationCode({ userId: USER, tool: "remover_posicao", args }, SECRET, NOW);
  assert.equal(readConfirmationCode(code, { userId: USER, tool: "remover_posicao", args: { ...args, positionId: "p2" } }, SECRET, NOW), false);
  assert.equal(readConfirmationCode(code, { userId: USER, tool: "liquidar_posicao", args }, SECRET, NOW), false);
  assert.equal(readConfirmationCode(code, { userId: OTHER_USER, tool: "remover_posicao", args }, SECRET, NOW), false);
});

test("código de confirmação: expira e recusa assinatura errada, segredo errado e lixo", () => {
  const args = { positionId: "p1" };
  const code = createConfirmationCode({ userId: USER, tool: "remover_posicao", args }, SECRET, NOW);
  const context = { userId: USER, tool: "remover_posicao", args };
  assert.equal(readConfirmationCode(code, context, SECRET, new Date(NOW.getTime() + CONFIRMATION_TTL_MS - 1)), true);
  assert.equal(readConfirmationCode(code, context, SECRET, new Date(NOW.getTime() + CONFIRMATION_TTL_MS)), false);
  assert.equal(readConfirmationCode(code, context, "outro-segredo-de-teste-com-mais-de-32-caracteres", NOW), false);

  const [payload, signature] = code.split(".");
  const flipped = `${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  assert.equal(readConfirmationCode(flipped, context, SECRET, NOW), false);
  assert.equal(readConfirmationCode(`${payload}x.${signature}`, context, SECRET, NOW), false);
  assert.equal(readConfirmationCode("", context, SECRET, NOW), false);
  assert.equal(readConfirmationCode("sem-ponto", context, SECRET, NOW), false);
  assert.equal(readConfirmationCode("a".repeat(5000), context, SECRET, NOW), false);
  assert.equal(readConfirmationCode(code, context, undefined, NOW), false);
});

test("código de confirmação: sem segredo configurado não se emite", () => {
  assert.throws(() => createConfirmationCode({ userId: USER, tool: "x", args: {} }, undefined, NOW), /BETTER_AUTH_SECRET/);
});
