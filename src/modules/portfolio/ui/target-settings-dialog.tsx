"use client";

import { Dialog } from "@base-ui/react/dialog";
import { CircleNotchIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useEffect, useState } from "react";

import { loadTargetEditorAction } from "@/app/actions/target-plan";
import { confirmDiscardChanges } from "@/components/product/unsaved-changes";
import type { TargetEditorResult } from "@/modules/portfolio/application/get-target-editor";
import { backdropClass } from "@/modules/portfolio/ui/edit-dialogs";
import { TargetEditor } from "@/modules/portfolio/ui/target-editor";

// Ajustes da Visão geral (spec 116): as metas da carteira, que eram a seção
// Investimentos da Configuração, num modal aberto pelo botão "Ajustes". O editor
// é carregado ao abrir e descartado ao fechar; fechar com alterações por salvar
// pergunta antes (o editor mantém a contagem em `unsaved-changes`).

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(1180px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

/** Busca o editor ao montar (o modal só monta o conteúdo aberto) e mostra o que voltou. */
function LoadedEditor({ month }: { month: string | null }) {
  const [result, setResult] = useState<TargetEditorResult | null>(null);

  useEffect(() => {
    let cancelled = false;

    loadTargetEditorAction(month ?? undefined)
      .then((loaded) => !cancelled && setResult(loaded))
      .catch(() => !cancelled && setResult({ state: "error", message: "Não foi possível carregar as metas." }));

    return () => {
      cancelled = true;
    };
  }, [month]);

  if (!result) {
    return (
      <div className="grid min-h-[40dvh] place-items-center text-muted-foreground" role="status" aria-label="Carregando as metas">
        <CircleNotchIcon aria-hidden="true" className="animate-spin" size={22} weight="bold" />
      </div>
    );
  }

  if (result.state === "ready") {
    return <TargetEditor editor={result.editor} />;
  }

  return (
    <div className="grid min-h-[30dvh] place-items-center px-6 py-10 text-center">
      <div className="max-w-md">
        <WarningCircleIcon
          aria-hidden="true"
          className={result.state === "error" ? "mx-auto text-destructive" : "mx-auto text-primary"}
          size={22}
          weight="duotone"
        />
        {result.state === "error" ? (
          <p role="alert" className="mt-3 text-sm text-muted-foreground">
            Não foi possível ler as metas. {result.message}
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Ainda não há posições.{" "}
            <Link href="/configuracao#backup" className="text-foreground underline underline-offset-2">
              Restaure um backup
            </Link>{" "}
            ou inclua posições em Posições: as metas padrão são criadas a partir das categorias da carteira.
          </p>
        )}
      </div>
    </div>
  );
}

export function TargetSettingsDialog({
  open,
  onOpenChange,
  month,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A competência aberta (AAAA-MM), que define o mês da prévia de comprar e vender. */
  month: string | null;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !confirmDiscardChanges()) {
          return;
        }
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="target-settings-dialog">
          <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">Ajustes</Dialog.Title>
              <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">Metas da carteira</Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Fechar"
              className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <XIcon aria-hidden="true" size={14} weight="bold" />
            </Dialog.Close>
          </header>
          <LoadedEditor month={month} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
