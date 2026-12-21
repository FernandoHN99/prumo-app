"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

// Telas que se atualizam sozinhas (spec 122). Com a aba visível, consulta a marca de mudança dos dados do usuário
// (`GET /api/live`) a cada 15 s, e também ao voltar o foco, ao ficar visível e ao voltar a conexão. Se o número difere
// daquele com que o servidor montou a tela (o Claude gravou pelo MCP, outro aparelho editou, o job repreçou o mês, ou a
// tela veio do cache do navegador), relê a tela com `router.refresh()`, que mantém o estado do navegador. Uma gravação do
// próprio usuário já chega montada com a versão nova, então não relê duas vezes. Com um diálogo aberto adia a leitura, para nada mudar embaixo de quem digita, e
// a faz assim que ele fecha. Resposta 401 (sessão encerrada ou falha passageira ao lê-la) pausa as consultas
// periódicas; uma nova montagem da tela, a volta do foco ou da conexão tenta de novo.

export const LIVE_POLL_MS = 15_000;
const IDLE_RETRY_MS = 1_500;

const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

export function LiveRefresh({ version }: { version: string | null }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  // A versão com que a tela aberta foi montada; muda quando o servidor a monta de novo.
  const rendered = useRef(version);

  useEffect(() => {
    rendered.current = version;
  }, [version]);

  useEffect(() => {
    let inFlight = false;
    let pending = false;
    // Uma resposta 401 pausa as consultas por tempo; só o foco, a visibilidade e a conexão voltam a tentar.
    let paused = false;
    let idleTimer: number | undefined;

    const refreshWhenIdle = () => {
      window.clearTimeout(idleTimer);

      if (!pending) {
        return;
      }

      if (dialogOpen()) {
        idleTimer = window.setTimeout(refreshWhenIdle, IDLE_RETRY_MS);
        return;
      }

      pending = false;
      startTransition(() => router.refresh());
    };

    const check = async () => {
      if (inFlight || document.visibilityState !== "visible") {
        return;
      }

      inFlight = true;

      try {
        const response = await fetch("/api/live", { cache: "no-store", credentials: "same-origin" });

        if (response.status === 401) {
          // Sessão encerrada, ou falha passageira ao lê-la.
          paused = true;
          return;
        }

        paused = false;

        if (!response.ok) {
          return;
        }

        const { version: current } = (await response.json()) as { version?: string };

        if (typeof current !== "string") {
          return;
        }

        if (rendered.current === null) {
          // A tela não soube a própria versão: passa a valer a primeira consulta.
          rendered.current = current;
        } else if (current !== rendered.current) {
          pending = true;
        }

        refreshWhenIdle();
      } catch {
        // Sem conexão: a próxima consulta tenta de novo.
      } finally {
        inFlight = false;
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        paused = false;
        void check();
      }
    };

    const interval = window.setInterval(() => {
      if (!paused) {
        void check();
      }
    }, LIVE_POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    void check();

    return () => {
      window.clearInterval(interval);
      window.clearTimeout(idleTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [router]);

  return null;
}
