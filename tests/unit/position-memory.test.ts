import assert from "node:assert/strict";
import { test } from "node:test";

import {
  parsePositionMemory,
  positionsReturn,
  serializePositionMemory,
  type PositionMemory,
} from "@/components/product/position-memory";

// Spec 110: Posições lembra o ativo aberto ao passar pela Visão geral, enquanto
// a competência não mudar. O cookie vem do navegador, então a leitura é estrita.

const memory: PositionMemory = {
  userId: "user-1",
  month: "2026-09",
  href: "/posicoes/conta-1/ativo-1?mes=2026-09&classe=Cripto&ordem=share.desc",
  label: "Bitcoin 01",
};

test("o cookie volta como foi gravado, para o mesmo usuário", () => {
  assert.deepEqual(parsePositionMemory(serializePositionMemory(memory), "user-1"), {
    href: memory.href,
    label: memory.label,
    month: "2026-09",
  });
});

test("aceita o valor já decodificado pelo servidor, com acentos e porcentagem no nome", () => {
  const named = { ...memory, label: "Ação 100% Brasil" };
  const decoded = decodeURIComponent(serializePositionMemory(named));

  assert.equal(parsePositionMemory(decoded, "user-1")?.label, "Ação 100% Brasil");
  assert.equal(parsePositionMemory(serializePositionMemory(named), "user-1")?.label, "Ação 100% Brasil");
});

test("a memória sem competência na URL é válida, com mês nulo", () => {
  const raw = serializePositionMemory({ ...memory, month: null, href: "/posicoes/conta-1/ativo-1" });

  assert.equal(parsePositionMemory(raw, "user-1")?.month, null);
});

test("outro usuário no mesmo navegador não herda o ativo", () => {
  assert.equal(parsePositionMemory(serializePositionMemory(memory), "user-2"), null);
});

test("descarta o que não é o formato esperado", () => {
  const bad = (patch: Partial<Record<keyof PositionMemory, unknown>>) =>
    parsePositionMemory(encodeURIComponent(JSON.stringify({ ...memory, ...patch })), "user-1");

  assert.equal(bad({ href: "https://exemplo.com/posicoes/a/b" }), null);
  assert.equal(bad({ href: "//exemplo.com/posicoes/a/b" }), null);
  assert.equal(bad({ href: "/configuracao" }), null);
  assert.equal(bad({ href: "/posicoes/a/b#x" }), null);
  assert.equal(bad({ month: "setembro" }), null);
  assert.equal(bad({ label: "" }), null);
  assert.equal(bad({ label: 7 }), null);
  assert.equal(parsePositionMemory("não é json", "user-1"), null);
  assert.equal(parsePositionMemory("%E0%A4%A", "user-1"), null);
  assert.equal(parsePositionMemory(undefined, "user-1"), null);
});

test("o nome longo é cortado ao gravar", () => {
  const raw = serializePositionMemory({ ...memory, label: "x".repeat(300) });

  assert.equal(parsePositionMemory(raw, "user-1")?.label.length, 80);
});

test("Posições volta ao ativo vindo de outra tela, na mesma competência", () => {
  const back = parsePositionMemory(serializePositionMemory(memory), "user-1");

  assert.equal(positionsReturn(back, "overview", "2026-09")?.href, memory.href);
  assert.equal(positionsReturn(back, "pension", "2026-09")?.href, memory.href);
});

test("mudou a competência no caminho: Posições recomeça na lista", () => {
  const back = parsePositionMemory(serializePositionMemory(memory), "user-1");

  assert.equal(positionsReturn(back, "overview", "2026-08"), null);
  assert.equal(positionsReturn(back, "overview", null), null);
});

test("dentro de Posições o item leva à lista, não ao ativo em que já se está", () => {
  const back = parsePositionMemory(serializePositionMemory(memory), "user-1");

  assert.equal(positionsReturn(back, "positions", "2026-09"), null);
});

test("sem memória, nada a restaurar; sem mês dos dois lados, vale", () => {
  assert.equal(positionsReturn(null, "overview", "2026-09"), null);
  assert.equal(positionsReturn(undefined, "overview", "2026-09"), null);

  const open = parsePositionMemory(serializePositionMemory({ ...memory, month: null, href: "/posicoes/c/a" }), "user-1");
  assert.equal(positionsReturn(open, "overview", null)?.href, "/posicoes/c/a");
});
