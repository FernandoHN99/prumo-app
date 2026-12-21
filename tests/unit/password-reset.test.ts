import assert from "node:assert/strict";
import { test } from "node:test";

import { checkNewPassword, MIN_PASSWORD_LENGTH } from "@/modules/auth/password-rules";
import { buildResetPasswordEmail, resetIdempotencyKey } from "@/modules/auth/reset-email";

// Spec 106: redefinir a senha pelo e-mail. Regras puras, sem rede nem banco.

const LONG = "senha-nova-123";

test("a senha nova precisa ter o mínimo de caracteres do cadastro", () => {
  assert.equal(MIN_PASSWORD_LENGTH, 10);
  assert.match(checkNewPassword("curta123", "curta123") ?? "", /10 caracteres/);
  assert.equal(checkNewPassword("a".repeat(10), "a".repeat(10)), null);
});

test("as duas senhas digitadas precisam ser iguais", () => {
  assert.match(checkNewPassword(LONG, `${LONG}x`) ?? "", /não são iguais/);
  assert.equal(checkNewPassword(LONG, LONG), null);
});

test("senha vazia pede o preenchimento antes de qualquer outra regra", () => {
  assert.match(checkNewPassword("", "") ?? "", /Preencha/);
  assert.match(checkNewPassword(LONG, "") ?? "", /Preencha/);
});

test("a diferença de maiúsculas e espaços vale: a comparação é exata", () => {
  assert.match(checkNewPassword(LONG, LONG.toUpperCase()) ?? "", /não são iguais/);
  assert.match(checkNewPassword(LONG, `${LONG} `) ?? "", /não são iguais/);
});

test("o e-mail leva o link, a validade e o aviso para quem não pediu", () => {
  const url = "https://app.exemplo.test/api/auth/reset-password/abc123?callbackURL=%2Fentrar%2Fredefinir-senha";
  const email = buildResetPasswordEmail({ name: "Maria", url, expiresInMinutes: 60 });

  assert.equal(email.subject, "Redefinir a senha do Prumo");
  assert.ok(email.text.includes(url), "o texto puro traz o link");
  assert.ok(email.html.includes(`href="${url.replaceAll("&", "&amp;")}"`), "o HTML traz o link no botão");
  for (const body of [email.text, email.html]) {
    assert.match(body, /Maria/);
    assert.match(body, /1 hora/);
    assert.match(body, /ignore este e-mail/i);
  }
});

test("a validade em minutos fala em horas quando for um número inteiro delas", () => {
  const link = "https://app.exemplo.test/x";
  assert.match(buildResetPasswordEmail({ name: "A", url: link, expiresInMinutes: 120 }).text, /2 horas/);
  assert.match(buildResetPasswordEmail({ name: "A", url: link, expiresInMinutes: 30 }).text, /30 minutos/);
});

test("o nome do usuário não injeta HTML no e-mail", () => {
  const email = buildResetPasswordEmail({
    name: `<img src=x onerror="alert(1)"> & Cia`,
    url: "https://app.exemplo.test/x?a=1&b=2",
    expiresInMinutes: 60,
  });

  assert.ok(!email.html.includes("<img"), "o nome é escapado");
  assert.ok(email.html.includes("&lt;img"), "o nome aparece como texto");
  assert.ok(email.html.includes("&amp; Cia"));
  assert.ok(email.html.includes("a=1&amp;b=2"), "o & do link é escapado no atributo");
  assert.ok(email.text.includes("<img"), "o texto puro não precisa escapar");
});

test("sem nome, a saudação é neutra", () => {
  const email = buildResetPasswordEmail({ name: "  ", url: "https://app.exemplo.test/x", expiresInMinutes: 60 });
  assert.match(email.text, /^Olá,/);
});

test("a chave de idempotência é estável, não contém o token e muda com ele", () => {
  const first = resetIdempotencyKey("token-secreto-1");

  assert.equal(first, resetIdempotencyKey("token-secreto-1"));
  assert.notEqual(first, resetIdempotencyKey("token-secreto-2"));
  assert.ok(!first.includes("token-secreto-1"));
  assert.match(first, /^reset-password\/[0-9a-f]{32}$/);
});
