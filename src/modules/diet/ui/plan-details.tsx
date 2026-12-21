"use client";

import { ListBulletsIcon, PencilSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import type { DietActionResult } from "@/app/actions/diet";
import { Badge } from "@/components/product/badge";
import { headerButton } from "@/components/product/page-controls";
import type { DietAdjustmentView, DietItemView, DietPlanDetail } from "@/modules/diet/application/get-diet-view";
import { formatDateShort } from "@/modules/diet/domain/dates";
import type { Macros } from "@/modules/diet/domain/macros";
import { DialogShell, ItemMacrosDialog } from "@/modules/diet/ui/diet-dialogs";
import { AdjustmentActions, NewAdjustmentButton } from "@/modules/diet/ui/diet-manage";
import { formatKcal, formatOneDecimal, formatQuantity, SOURCE_LABELS } from "@/modules/diet/ui/diet-format";
import { EditToast, type EditToastState } from "@/modules/portfolio/ui/edit-toast";

// Os detalhes de uma dieta (spec 137), só quando o usuário pede: as refeições com os números de cada item (e o lápis
// para corrigir) e os ajustes do período. Um ajuste novo nasce no último dia do período aberto, que é onde a lista o mostra. A consulta do dia a dia é pelo PDF; a tela do check-in mostra só o resumo.

export function PlanDetailsButton({ plan, adjustments, newAdjustmentDate }: { plan: DietPlanDetail; adjustments: DietAdjustmentView[]; newAdjustmentDate: string }) {
  const router = useRouter();
  const sequence = useRef(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<DietItemView | null>(null);
  const [toast, setToast] = useState<EditToastState | null>(null);
  const { summary } = plan;

  const done = (result: DietActionResult) => {
    setToast({ id: ++sequence.current, tone: result.ok ? "success" : "error", message: result.message });
    if (result.ok) router.refresh();
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={headerButton({ variant: "secondary" })} data-testid="diet-plan-details">
        <ListBulletsIcon aria-hidden="true" size={14} weight="bold" />
        Ver refeições
      </button>
      <DialogShell
        open={open}
        onOpenChange={setOpen}
        title={`Dieta ${summary.label}`}
        description={[summary.dayStructure, summary.professional, summary.waterLiters ? `${formatOneDecimal(summary.waterLiters)} L de água por dia` : null].filter(Boolean).join(" · ")}
        testId="diet-plan-dialog"
        wide
      >
        <div className="min-h-0 overflow-y-auto">
          <section aria-label="Ajustes" className="border-b border-border/60 px-5 py-4 sm:px-7">
            <header className="flex items-center gap-2">
              <h4 className="text-sm font-semibold">Ajustes</h4>
              <span className="ml-auto">
                <NewAdjustmentButton planId={summary.id} today={newAdjustmentDate} />
              </span>
            </header>
            {adjustments.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">Nenhum ajuste neste período.</p> : null}
            <ul className="mt-2 space-y-3">
              {adjustments.map((adjustment) => (
                <li key={adjustment.id} className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
                  <span className="min-w-0">
                    <span className="mr-2 font-mono text-foreground">{formatDateShort(adjustment.date)}</span>
                    <span className="whitespace-pre-line">{adjustment.description}</span>
                  </span>
                  <AdjustmentActions planId={summary.id} adjustment={adjustment} />
                </li>
              ))}
            </ul>
          </section>
          <Meals plan={plan} onEdit={setEditing} />
        </div>
      </DialogShell>
      <ItemMacrosDialog planId={summary.id} item={editing} open={editing !== null} onOpenChange={(next) => !next && setEditing(null)} onDone={done} />
      <EditToast toast={toast} onDismiss={() => setToast(null)} onUndo={() => undefined} undoing={false} />
    </>
  );
}

const macrosText = (macros: Macros) => `${formatOneDecimal(macros.proteinG)} P · ${formatOneDecimal(macros.carbsG)} C · ${formatOneDecimal(macros.fatG)} G`;

function Meals({ plan, onEdit }: { plan: DietPlanDetail; onEdit: (item: DietItemView) => void }) {
  const dayLabel = new Map(plan.dayTypes.map((type) => [type.id, type.label]));

  if (plan.meals.length === 0) {
    return <p className="px-5 py-4 text-sm text-muted-foreground sm:px-7">As refeições ainda não foram cadastradas. Peça ao assistente pelo MCP para ler o PDF.</p>;
  }

  return (
    <div className="divide-y divide-border/60">
      {plan.meals.map((meal) => (
        <div key={meal.id} className="px-5 py-4 sm:px-7" data-testid="diet-meal">
          <h4 className="flex items-center gap-2 text-sm font-semibold">
            {meal.name}
            {meal.optional ? <Badge tone="neutral">fora dos totais</Badge> : null}
          </h4>
          {meal.notes ? <p className="mt-1 text-xs text-muted-foreground">{meal.notes}</p> : null}
          <ul className="mt-2 divide-y divide-border/40">
            {meal.items.map((item) => (
              <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2 text-xs" data-testid="diet-item">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {item.dayTypeId ? <Badge tone="accent">{dayLabel.get(item.dayTypeId)}</Badge> : null}
                    <span className="font-mono text-muted-foreground">{formatQuantity(item.quantity, item.unit)}</span>
                    <span className="text-foreground">{item.food}</span>
                  </p>
                  {item.macros ? <p className="mt-0.5 font-mono text-[length:var(--fs-10)] text-muted-foreground sm:hidden">{macrosText(item.macros)}</p> : null}
                  {item.referenceSource ? (
                    <p className="mt-0.5 text-[length:var(--fs-10)] text-muted-foreground">
                      {SOURCE_LABELS[item.referenceSource]}
                      {item.referenceName ? `: ${item.referenceName}` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-right font-mono whitespace-nowrap">
                    {item.macros ? (
                      <>
                        {formatKcal(item.macros.kcal)}
                        <span className="hidden text-[length:var(--fs-10)] text-muted-foreground sm:block">{macrosText(item.macros)}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => onEdit(item)}
                    aria-label={`Editar calorias e macros de ${item.food}`}
                    className="grid size-8 place-items-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <PencilSimpleIcon aria-hidden="true" size={14} weight="duotone" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
