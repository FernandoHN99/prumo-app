"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { AdjustmentsButton } from "@/components/product/adjustments-button";
import { TargetSettingsDialog } from "@/modules/portfolio/ui/target-settings-dialog";

/**
 * O botão "Ajustes" da Visão geral e o modal das metas da carteira (spec 116).
 * `?ajustes=1` abre o modal direto, como o redirecionamento da antiga seção
 * Investimentos da Configuração.
 */
export function TargetSettingsTrigger({ month }: { month: string }) {
  const params = useSearchParams();
  const [open, setOpen] = useState(() => params.get("ajustes") === "1");

  return (
    <>
      <AdjustmentsButton onClick={() => setOpen(true)} testId="target-settings-button" expanded={open} />
      <TargetSettingsDialog open={open} onOpenChange={setOpen} month={month} />
    </>
  );
}
