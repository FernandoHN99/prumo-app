"use client";

import { CheckIcon, CircleNotchIcon, CopyIcon, PlugsConnectedIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { revokeMcpConnectionAction } from "@/app/actions/mcp";
import { showAppToast } from "@/components/product/app-toaster";
import { Badge } from "@/components/product/badge";
import { LocalDateTime } from "@/components/product/local-time";
import { secondaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

// Conexões com assistentes na Configuração (specs 109, 111 e 134): o endereço do MCP, que serve a qualquer
// assistente compatível (Claude, Claude Code, Codex, ChatGPT), para ligá-lo aos dados do app, e as conexões já autorizadas (com a permissão de cada uma), com o botão de desconectar.

export type ConnectionRow = { id: string; clientName: string; canWrite: boolean; createdAt: string; lastUsedAt: string | null };

function CopyableCommand({ label, command }: { label: string; command: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showAppToast({ tone: "error", title: "Não foi possível copiar. Selecione o texto e copie." });
    }
  }

  return (
    <div>
      <p className="text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">{label}</p>
      <div className="mt-1.5 flex items-start gap-2 rounded-lg border border-border bg-background/60 p-2.5">
        <code className="min-w-0 flex-1 text-[length:var(--fs-11)] leading-relaxed break-all text-foreground">{command}</code>
        <button
          type="button"
          onClick={copy}
          aria-label={`Copiar: ${label}`}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {copied ? <CheckIcon aria-hidden="true" size={14} className="text-primary" /> : <CopyIcon aria-hidden="true" size={14} />}
        </button>
      </div>
    </div>
  );
}

export function ConnectionsPanel({ mcpUrl, connections }: { mcpUrl: string; connections: ConnectionRow[] }) {
  const router = useRouter();
  const [revoking, setRevoking] = useState<string | null>(null);

  async function revoke(id: string) {
    setRevoking(id);
    const result = await revokeMcpConnectionAction(id).catch(() => ({ ok: false, message: "Não foi possível desconectar agora." }));
    setRevoking(null);
    showAppToast({ tone: result.ok ? "success" : "error", title: result.message });

    if (result.ok) {
      router.refresh();
    }
  }

  return (
    <section className="premium-panel rounded-[24px] p-5 sm:p-6" aria-labelledby="mcp-title">
      <div className="flex items-center gap-3">
        <PlugsConnectedIcon aria-hidden="true" className="shrink-0 text-primary" size={28} weight="duotone" />
        <div className="min-w-0">
          <h2 id="mcp-title" className="text-base font-semibold tracking-[-0.025em]">
            Conexões com assistentes
          </h2>
          <p className="text-[length:var(--fs-11)] text-muted-foreground">
            Deixa um assistente de IA ler os seus dados e, se você permitir ao autorizar, lançar e alterar, para conversarem sobre as
            decisões do mês.
          </p>
        </div>
      </div>

      <div className="mt-5 space-y-4">
        <CopyableCommand label="Endereço do MCP" command={mcpUrl} />
        <p className="text-[length:var(--fs-11)] text-muted-foreground">
          Cole este endereço como servidor MCP no assistente (Claude, Claude Code, Codex, ChatGPT ou outro) e escolha a autenticação{" "}
          <strong className="font-semibold text-foreground">OAuth</strong> quando ele perguntar: o navegador abre esta tela para você
          autorizar.
        </p>
      </div>

      <div className="mt-6">
        <h3 className="text-sm font-semibold tracking-[-0.02em]">Conexões autorizadas</h3>
        {connections.length === 0 ? (
          <p className="mt-2 text-[length:var(--fs-11)] text-muted-foreground">Nenhuma conexão ativa.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {connections.map((connection) => (
              <li key={connection.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{connection.clientName}</span>
                    <Badge tone={connection.canWrite ? "warning" : "primary"}>{connection.canWrite ? "Leitura e escrita" : "Só leitura"}</Badge>
                  </p>
                  <p className="text-[length:var(--fs-11)] text-muted-foreground">
                    Autorizada em <LocalDateTime iso={connection.createdAt} />
                    {" · "}
                    {connection.lastUsedAt ? (
                      <>
                        último uso em <LocalDateTime iso={connection.lastUsedAt} />
                      </>
                    ) : (
                      "ainda não usada"
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => revoke(connection.id)}
                  disabled={revoking === connection.id}
                  className={secondaryButtonClass}
                >
                  {revoking === connection.id ? <CircleNotchIcon aria-hidden="true" size={14} className="mr-1.5 animate-spin" /> : null}
                  Desconectar
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
