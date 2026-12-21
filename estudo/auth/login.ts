// Rode com: pnpm exec tsx estudo/auth/login.ts
// Dados fictícios, sem acesso ao app ou ao banco real.
// Simplificado: uma conta, hash com parâmetros de exemplo e cookie sem assinatura.
// Não simulamos HTTP, limite de tentativas nem todos os atributos do cookie.

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const usuarioCadastrado = {
  id: "usuario-de-teste",
  name: "Ana Teste",
  email: "ana@exemplo.com",
};

// O hash permite conferir a senha sem guardar a senha original.
const salt = randomBytes(16).toString("hex");
const hashDaSenhaCadastrada = scryptSync("senha-ficticia-123", salt, 64);

const users = new Map<string, typeof usuarioCadastrado>();
users.set(usuarioCadastrado.email, usuarioCadastrado);

const authAccounts = new Map<string, Buffer>();
authAccounts.set(usuarioCadastrado.id, hashDaSenhaCadastrada);

type Session = { userId: string; expiresAt: Date };
const sessions = new Map<string, Session>();
let cookieNoNavegador = "";

// src/modules/auth/ui/sign-in-form.tsx:97
console.log("\n1. A pessoa preenche o login e clica em Entrar.");

const emailDigitado = "ana@exemplo.com";
const senhaDigitada = "senha-ficticia-123";

const pedidoDeLogin = {
  email: emailDigitado,
  password: senhaDigitada,
};

console.log("O navegador envia o e-mail e a senha para /api/auth/sign-in/email.");

// src/proxy.ts:35
console.log("\n2. O pedido de login pode chegar ao servidor sem cookie.");
console.log("As rotas de autenticação ficam fora da conferência do proxy.");

// src/app/api/auth/[...all]/route.ts:6; src/modules/auth/auth.ts:65
console.log("\n3. O Better Auth confere o e-mail e a senha.");

const usuarioEncontrado = users.get(pedidoDeLogin.email);

if (usuarioEncontrado === undefined) {
  throw new Error("E-mail ou senha incorretos.");
}

console.log("A conta foi encontrada pelo e-mail.");

const hashGuardadoNoBanco = authAccounts.get(usuarioEncontrado.id);

if (hashGuardadoNoBanco === undefined) {
  throw new Error("A conta de teste está sem senha cadastrada.");
}

const hashDaSenhaDigitada = scryptSync(pedidoDeLogin.password, salt, 64);
const senhaEstaCorreta = timingSafeEqual(hashDaSenhaDigitada, hashGuardadoNoBanco);

if (senhaEstaCorreta === false) {
  throw new Error("E-mail ou senha incorretos.");
}

console.log("A senha está correta.");

// A sessão registra quem entrou. O token é o código que identifica esse acesso.
const tokenDaSessao = randomBytes(32).toString("hex");
const validadeDaSessao = new Date();
validadeDaSessao.setDate(validadeDaSessao.getDate() + 7); // Sete dias, neste exemplo.

sessions.set(tokenDaSessao, {
  userId: usuarioEncontrado.id,
  expiresAt: validadeDaSessao,
});

// Aqui guardamos só o valor do cookie; o navegador real faz isso ao receber Set-Cookie.
cookieNoNavegador = tokenDaSessao;

console.log("O servidor criou a sessão no banco.");
console.log("O navegador guardou o código da sessão no cookie.");

// src/proxy.ts:8; src/modules/auth/session.ts:14; src/modules/auth/auth.ts:92
console.log("\n4. A pessoa abre /configuracao.");

if (cookieNoNavegador !== "") {
  console.log("O navegador enviou o cookie. O proxy deixa o pedido passar.");
}

const sessaoEncontrada = sessions.get(cookieNoNavegador);

if (sessaoEncontrada === undefined) {
  throw new Error("A sessão não existe. A pessoa precisa entrar de novo.");
}

if (sessaoEncontrada.expiresAt <= new Date()) {
  throw new Error("A sessão venceu. A pessoa precisa entrar de novo.");
}

console.log("O servidor encontrou uma sessão válida no banco. A página pode abrir.");

const cookieDeOutroNavegador = "";

if (cookieDeOutroNavegador === "") {
  console.log("Sem cookie, o proxy mandaria a pessoa para /entrar.");
}

// src/modules/auth/ui/account-panel.tsx:18; src/modules/auth/session.ts:28
console.log("\n5. A pessoa clica em Sair.");

const copiaDoCookieAntigo = cookieNoNavegador;
sessions.delete(cookieNoNavegador);
cookieNoNavegador = "";

console.log("O servidor apagou a sessão. O navegador apagou o cookie.");

if (copiaDoCookieAntigo !== "") {
  console.log("Se alguém usar o cookie antigo, o proxy ainda deixa o pedido passar.");
}

const sessaoDepoisDeSair = sessions.get(copiaDoCookieAntigo);

if (sessaoDepoisDeSair === undefined) {
  console.log("Mas a sessão já não existe no banco. O servidor manda abrir /entrar.");
}

// src/modules/auth/ui/auth-messages.ts:6
console.log("\nOutra tentativa, agora com a senha errada.");

const senhaErrada = "senha-errada";
const hashDaSenhaErrada = scryptSync(senhaErrada, salt, 64);
const senhaErradaConfere = timingSafeEqual(hashDaSenhaErrada, hashGuardadoNoBanco);

if (senhaErradaConfere === false) {
  console.log("E-mail ou senha incorretos.");
  console.log("Nenhuma sessão foi criada para essa tentativa.");
}
