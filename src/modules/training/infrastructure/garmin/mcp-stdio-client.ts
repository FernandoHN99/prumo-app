import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

// Cliente MCP mínimo por stdio (JSON-RPC, uma mensagem por linha): o bastante para chamar ferramentas de um servidor
// local, sem IA no meio. Só o roteiro de sincronização usa; o app publicado nunca inicia processos.

const TIMEOUT_MS = 180_000;
const PROTOCOL_VERSION = "2025-06-18";

/** O servidor é de terceiros: recebe só o ambiente de que precisa, nunca as variáveis do app (banco, chaves). */
const INHERITED = /^(PATH|HOME|USER|TMPDIR|LANG|LC_\w+|SSL_CERT_\w+|(HTTPS?|NO|ALL)_PROXY|(https?|no|all)_proxy|UV_\w+|XDG_\w+|GARMIN_PERSONAL_API_KEY|GARMIN_MCP_DOWNLOAD_DIR)$/;

export const childEnvironment = (environment: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(environment).filter(([name]) => INHERITED.test(name)));

type Message = { id?: number; result?: unknown; error?: { message?: string } };
type Pending = { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout };

export class McpStdioClient {
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  private constructor(private readonly process: ChildProcessWithoutNullStreams) {
    createInterface({ input: process.stdout }).on("line", (line) => this.receive(line));
    // O que o servidor escreve em stderr pode trazer dados: não é repassado ao log.
    process.stderr.resume();
    process.on("error", (error) => this.fail(new Error(`Não foi possível iniciar o servidor MCP: ${error.message}`)));
    process.on("exit", (code) => this.fail(new Error(`O servidor MCP encerrou (código ${code ?? "desconhecido"}).`)));
    process.stdin.on("error", () => {});
  }

  static async start(command: string, args: readonly string[]) {
    const client = new McpStdioClient(spawn(command, args, { stdio: "pipe", env: childEnvironment(process.env) as NodeJS.ProcessEnv }));

    try {
      await client.request("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "prumo-sync", version: "1" } });
    } catch (error) {
      client.close();
      throw error;
    }

    client.send({ method: "notifications/initialized" });
    return client;
  }

  /** O texto devolvido pela ferramenta, já lido como JSON. */
  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    const result = (await this.request("tools/call", { name, arguments: args })) as { isError?: boolean; content?: { type: string; text?: string }[] };
    const text = result.content?.find((part) => part.type === "text")?.text ?? "";

    if (result.isError) {
      throw new Error(`${name} falhou: ${text.slice(0, 300)}`);
    }

    return JSON.parse(text);
  }

  close() {
    this.process.removeAllListeners("exit");
    this.process.kill();
  }

  private send(message: Record<string, unknown>) {
    this.process.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  }

  private request(method: string, params: Record<string, unknown>) {
    const id = this.nextId++;

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`O servidor MCP não respondeu a ${method}.`));
      }, TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ id, method, params });
    });
  }

  private receive(line: string) {
    let message: Message;

    try {
      message = JSON.parse(line) as Message;
    } catch {
      return;
    }

    const pending = message.id === undefined ? undefined : this.pending.get(message.id);

    if (!pending) return;

    this.pending.delete(message.id!);
    clearTimeout(pending.timer);

    if (message.error) pending.reject(new Error(message.error.message ?? "Erro no servidor MCP."));
    else pending.resolve(message.result);
  }

  private fail(error: Error) {
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
  }
}
