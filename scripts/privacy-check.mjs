#!/usr/bin/env node
// Barra termos pessoais no repositório público (docs/privacidade.md).
//
// A lista fica fora do Git, em `.private/denylist.txt` (um termo por linha, `#` comenta, sem
// diferença de maiúsculas). Num worktree, vale a do checkout principal. Sem a lista, não há o
// que conferir e o script só avisa.
//
//   pnpm privacy:check            confere todos os arquivos versionados
//   pnpm privacy:check --staged   confere só o que vai no próximo commit (hook de pre-commit)

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const staged = process.argv.includes("--staged");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

function denylistPath() {
  const local = path.resolve(".private/denylist.txt");
  if (existsSync(local)) return local;
  const common = git("rev-parse", "--path-format=absolute", "--git-common-dir").trim();
  const main = path.join(path.dirname(common), ".private/denylist.txt");
  return existsSync(main) ? main : null;
}

const listFile = denylistPath();
if (!listFile) {
  console.warn("privacy:check: sem .private/denylist.txt, nada a conferir (docs/privacidade.md).");
  process.exit(0);
}

const terms = readFileSync(listFile, "utf8")
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith("#"));
const lowered = terms.map((term) => term.toLowerCase());

const files = (staged ? git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z") : git("ls-files", "-z"))
  .split("\0")
  .filter(Boolean);

/** Conteúdo como vai para o commit: o do índice com --staged, o do disco no resto. */
function contentOf(file) {
  try {
    const buffer = staged ? execFileSync("git", ["show", `:${file}`], { maxBuffer: 64 * 1024 * 1024 }) : readFileSync(file);
    return buffer.includes(0) ? null : buffer.toString("utf8");
  } catch {
    return null;
  }
}

const findings = [];
for (const file of files) {
  const hitsInName = lowered.filter((term) => file.toLowerCase().includes(term));
  for (const term of hitsInName) findings.push(`${file}: nome do arquivo contém "${terms[lowered.indexOf(term)]}"`);

  const text = contentOf(file);
  if (text === null) continue;
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    const lower = line.toLowerCase();
    lowered.forEach((term, termIndex) => {
      if (lower.includes(term)) findings.push(`${file}:${index + 1}: contém "${terms[termIndex]}"`);
    });
  });
}

if (findings.length === 0) {
  console.log(`privacy:check: ${files.length} arquivo(s) sem termos da lista privada.`);
  process.exit(0);
}

console.error(findings.join("\n"));
console.error(
  `\nprivacy:check: ${findings.length} ocorrência(s) de termos da lista privada (${listFile}).` +
    "\nTroque por variável de ambiente, valor de exemplo ou referência a .private/ (docs/privacidade.md).",
);
process.exit(1);
