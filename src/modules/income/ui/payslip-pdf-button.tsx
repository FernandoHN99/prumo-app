"use client";

import { FilePdfIcon, SpinnerGapIcon } from "@phosphor-icons/react/dist/ssr";
import { useRef, useState, type ReactNode } from "react";

import type { StoredDocument } from "@/modules/income/application/income-documents";

// Botão que anexa o PDF de um holerite ao mês (spec 103). O arquivo vai ao servidor, que o guarda no armazenamento
// privado; a ligação ao mês só acontece quando o usuário salva. Nada é lido do PDF.

const MAX_BYTES = 2 * 1024 * 1024;

function base64Of(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(file);
  });
}

async function attachPayslip(file: File): Promise<{ ok: true; document: StoredDocument } | { ok: false; message: string }> {
  if (file.size === 0 || file.size > MAX_BYTES) {
    return { ok: false, message: "Escolha um PDF de até 2 MB." };
  }

  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    return { ok: false, message: "O arquivo precisa ser um PDF." };
  }

  try {
    const response = await fetch("/api/recebimentos/holerite", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: file.name, data: await base64Of(file) }),
    });
    const body = (await response.json().catch(() => null)) as { state?: string; document?: StoredDocument | null; message?: string } | null;

    if (body?.state === "stored") {
      return body.document ? { ok: true, document: body.document } : { ok: false, message: "Não há onde guardar o PDF neste ambiente." };
    }

    return { ok: false, message: body?.message ?? "Não consegui anexar o PDF." };
  } catch {
    return { ok: false, message: "Não consegui enviar o PDF. Verifique a conexão e tente de novo." };
  }
}

export function PayslipPdfButton({
  onAttached,
  onError,
  className,
  children = "Anexar holerite (PDF)",
}: {
  onAttached: (document: StoredDocument) => void;
  onError: (message: string) => void;
  className?: string;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setSending(true);
    const result = await attachPayslip(file);
    setSending(false);

    // O mesmo arquivo pode ser escolhido de novo depois de um erro.
    if (input.current) input.current.value = "";

    if (result.ok) onAttached(result.document);
    else onError(result.message);
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        tabIndex={-1}
        aria-label="Arquivo PDF do holerite"
        data-testid="payslip-pdf-input"
        className="sr-only"
        onChange={(event) => void pick(event.target.files?.[0])}
      />
      <button type="button" disabled={sending} onClick={() => input.current?.click()} className={className} data-testid="payslip-pdf-button">
        {sending ? (
          <>
            <SpinnerGapIcon aria-hidden="true" className="animate-spin" size={14} />
            Enviando o PDF…
          </>
        ) : (
          <>
            <FilePdfIcon aria-hidden="true" className="text-primary" size={15} weight="duotone" />
            {children}
          </>
        )}
      </button>
    </>
  );
}
