"use client";

import { FilePdfIcon, SpinnerGapIcon } from "@phosphor-icons/react/dist/ssr";
import { useRef, useState, type ReactNode } from "react";

import type { PayslipRead, PayslipReadResponse } from "@/modules/income/application/payslip-import";

// Botão que lê o holerite em PDF (spec 101): o arquivo vai ao servidor (que tira
// os dados pessoais, consulta a IA e confere os totais) e a prévia volta para o
// formulário do mês. Nada é gravado aqui.

const MAX_BYTES = 2 * 1024 * 1024;

function base64Of(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(file);
  });
}

async function readPayslip(file: File): Promise<{ ok: true; read: PayslipRead } | { ok: false; message: string }> {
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
    const body = (await response.json().catch(() => null)) as PayslipReadResponse | null;

    if (body?.state === "read") {
      return { ok: true, read: body };
    }

    return { ok: false, message: body?.state === "failed" ? body.message : "Não consegui ler o holerite." };
  } catch {
    return { ok: false, message: "Não consegui enviar o PDF. Verifique a conexão e tente de novo." };
  }
}

export function PayslipPdfButton({
  onRead,
  onError,
  className,
  children = "Ler holerite (PDF)",
}: {
  onRead: (read: PayslipRead) => void;
  onError: (message: string) => void;
  className?: string;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    const result = await readPayslip(file);
    setReading(false);

    // O mesmo arquivo pode ser escolhido de novo depois de um erro.
    if (input.current) input.current.value = "";

    if (result.ok) onRead(result.read);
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
      <button type="button" disabled={reading} onClick={() => input.current?.click()} className={className} data-testid="payslip-pdf-button">
        {reading ? (
          <>
            <SpinnerGapIcon aria-hidden="true" className="animate-spin" size={14} />
            Lendo o holerite…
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
