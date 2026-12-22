import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Spec 128: campos e gráficos saem das peças do núcleo, para o tamanho no
// celular e o toque nos gráficos não voltarem a divergir tela a tela.

const SRC = join(process.cwd(), "src");

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx") && !file.startsWith("generated"))
  .map((file) => ({ file, code: readFileSync(join(SRC, file), "utf8") }));

/** A tag inteira, até o `>` que está fora de chaves (há `=>` nos atributos). */
function openingTags(code: string, name: RegExp) {
  return [...code.matchAll(name)].map((match) => {
    let depth = 0;
    let end = match.index;

    for (; end < code.length; end++) {
      if (code[end] === "{") depth++;
      else if (code[end] === "}") depth--;
      else if (code[end] === ">" && depth === 0) break;
    }

    return { tag: code.slice(match.index, end), line: code.slice(0, match.index).split("\n").length };
  });
}

test("todo campo de texto usa o estilo do núcleo (components/ui/field)", () => {
  const loose = sources
    // Os campos compostos do design system têm o `<input>` dentro de `fieldBox`.
    .filter(({ file }) => !file.startsWith(join("components", "ui")))
    .flatMap(({ file, code }) =>
      openingTags(code, /<(input|textarea|select)(?=\s)/g)
        .filter(({ tag }) => !/type="(hidden|checkbox|radio|file|range|color)"/.test(tag))
        .filter(({ tag }) => !/\binputClass\b|\bfield\(/.test(tag))
        .map(({ line }) => `${file}:${line}`),
    );

  assert.deepEqual(loose, []);
});

test("nenhum campo muda a altura por fora das variantes de tamanho", () => {
  const overrides = sources.flatMap(({ file, code }) =>
    openingTags(code, /<(input|textarea|select)(?=\s)/g)
      // O valor editável do card é a única exceção: declara a altura do toque junto.
      .filter(({ tag }) => /(?<![\w-:])h-(\d|auto|\[)/.test(tag) && !/pointer-coarse:h-/.test(tag))
      .filter(({ tag }) => /\binputClass\b|\bfield\(/.test(tag))
      .map(({ line }) => `${file}:${line}`),
  );

  assert.deepEqual(overrides, []);
});

test("nenhum campo muda o tamanho do texto por fora das variantes", () => {
  const overrides = sources.flatMap(({ file, code }) =>
    openingTags(code, /<(input|textarea|select)(?=\s)/g)
      .filter(({ tag }) => /\binputClass\b|\bfield\(/.test(tag))
      .filter(({ tag }) => /(?<![\w-])text-(xs|sm|base|lg|xl|\d?xl|\[\d)/.test(tag))
      .map(({ line }) => `${file}:${line}`),
  );

  assert.deepEqual(overrides, []);
});

test("todo gráfico passa pela ChartFrame", () => {
  const frame = join("components", "product", "chart-frame.tsx");
  const loose = sources
    .filter(({ file, code }) => {
      if (file === frame) return false;
      // Quem desenha um gráfico (`<BarChart>`, `<LineChart>`…) o põe na moldura.
      return code.includes("ResponsiveContainer") || (/<[A-Z]\w*Chart\s[^>]*data=/.test(code) && !code.includes("<ChartFrame"));
    })
    .map(({ file }) => file);

  assert.deepEqual(loose, []);
});

test("a tabela só para leitores de tela fica dentro de um bloco sr-only", () => {
  // `sr-only` direto na `<table>` não limita a altura dela: a página estica e a barra lateral sai do lugar.
  const loose = sources.flatMap(({ file, code }) =>
    openingTags(code, /<table(?=[\s>])/g)
      .filter(({ tag }) => /\bsr-only\b/.test(tag))
      .map(({ line }) => `${file}:${line}`),
  );

  assert.deepEqual(loose, []);
});
