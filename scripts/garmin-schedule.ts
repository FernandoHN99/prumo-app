import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

// Agendamento da sincronização da Garmin no macOS (spec 144), por um agente do `launchd` gerado daqui:
//
//   pnpm garmin:schedule install [HH:MM]   uma vez por dia (padrão 07:10) e ao entrar no Mac
//   pnpm garmin:schedule status
//   pnpm garmin:schedule remove
//
// `ENV_FILE=.env pnpm garmin:schedule install` agenda contra a produção. Com o Mac dormindo no horário, roda ao
// acordar. O agente aponta para esta pasta e este Node: depois de mover o projeto ou trocar de Node, instale de novo.

const LABEL = "app.prumo.garmin-sync";
const root = path.resolve(import.meta.dirname, "..");
const plist = path.join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
const log = path.join(homedir(), "Library", "Logs", "prumo-garmin-sync.log");
const domain = `gui/${process.getuid?.()}`;

const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const strings = (values: string[]) => values.map((value) => `<string>${escape(value)}</string>`).join("");

const launchctl = (...args: string[]) => execFileSync("launchctl", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function unload() {
  try {
    launchctl("bootout", `${domain}/${LABEL}`);
  } catch {
    // Não estava carregado.
  }
}

function install(time: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) throw new Error("Use a hora no formato HH:MM.");

  const tsx = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  if (!existsSync(tsx)) throw new Error("Rode `pnpm install` antes.");
  const uvx = execFileSync("/usr/bin/which", ["uvx"], { encoding: "utf8" }).trim();
  const environment: Record<string, string> = { PATH: [path.dirname(uvx), path.dirname(process.execPath), "/usr/bin", "/bin"].join(":") };
  if (process.env.ENV_FILE) environment.ENV_FILE = process.env.ENV_FILE;

  mkdirSync(path.dirname(plist), { recursive: true });
  mkdirSync(path.dirname(log), { recursive: true });
  writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>${strings([process.execPath, tsx, path.join(root, "scripts", "garmin-sync.ts")])}</array>
  <key>WorkingDirectory</key><string>${escape(root)}</string>
  <key>EnvironmentVariables</key><dict>${Object.entries(environment)
    .map(([key, value]) => `<key>${key}</key><string>${escape(value)}</string>`)
    .join("")}</dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>${Number(match[1])}</integer><key>Minute</key><integer>${Number(match[2])}</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${escape(log)}</string>
  <key>StandardErrorPath</key><string>${escape(log)}</string>
</dict></plist>
`,
  );
  unload();
  launchctl("bootstrap", domain, plist);
  console.log(`Agendado todo dia às ${time}. Log: ${log}`);
}

function status() {
  if (!existsSync(plist)) {
    console.log("Sem agendamento instalado.");
    return;
  }
  try {
    const output = launchctl("print", `${domain}/${LABEL}`);
    console.log(output.split("\n").filter((line) => /^\t(state|runs|last exit code) =/.test(line)).join("\n"));
  } catch {
    console.log("Instalado, mas não carregado.");
  }
  console.log(`Agente: ${plist}\nLog: ${log}`);
}

const [action, time = "07:10"] = process.argv.slice(2);

if (process.platform !== "darwin") throw new Error("O agendamento usa o launchd, do macOS.");

if (action === "install") install(time);
else if (action === "status") status();
else if (action === "remove") {
  unload();
  rmSync(plist, { force: true });
  console.log("Agendamento removido.");
} else {
  console.log("Uso: pnpm garmin:schedule install [HH:MM] | status | remove");
  process.exitCode = 1;
}
