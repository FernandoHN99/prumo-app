"use client";

import { CarrotIcon } from "@phosphor-icons/react/dist/ssr";
import { useState } from "react";

import { deleteFoodAction, listFoodsAction, type DietActionResult } from "@/app/actions/diet";
import { headerButton } from "@/components/product/page-controls";
import type { DietFoodView } from "@/modules/diet/application/diet-foods";
import { normalizeLabel } from "@/modules/diet/domain/text";
import { DialogShell } from "@/modules/diet/ui/diet-dialogs";
import { formatKcal, formatOneDecimal, SOURCE_LABELS } from "@/modules/diet/ui/diet-format";
import { DeleteRecordButton } from "@/modules/diet/ui/diet-manage";
import { inputClass } from "@/modules/portfolio/ui/edit-dialogs";

// O cadastro de alimentos (specs 139 e 146): de onde saem as calorias das dietas, por 100 g. Só se apaga o que nenhuma
// dieta usa; cadastrar e corrigir continua com o assistente, que traz os valores da fonte.

type Foods = DietFoodView[] | "loading" | "failed";

export function FoodsButton() {
  const [open, setOpen] = useState(false);
  const [foods, setFoods] = useState<Foods>("loading");
  const load = async () => setFoods((await listFoodsAction().catch(() => null)) ?? "failed");

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFoods("loading");
          setOpen(true);
          void load();
        }}
        className={headerButton({ variant: "secondary" })}
        data-testid="diet-foods"
      >
        <CarrotIcon aria-hidden="true" size={14} weight="duotone" />
        Alimentos
      </button>
      <DialogShell open={open} onOpenChange={setOpen} title="Cadastro de alimentos" description="Os valores por 100 g que dão as calorias das dietas." testId="diet-foods-dialog" wide>
        <FoodsList foods={foods} onDeleted={load} />
      </DialogShell>
    </>
  );
}

function FoodsList({ foods, onDeleted }: { foods: Foods; onDeleted: () => Promise<void> }) {
  const [search, setSearch] = useState("");

  if (typeof foods === "string") {
    return <p className="px-5 py-6 text-sm text-muted-foreground sm:px-6">{foods === "loading" ? "Carregando…" : "Não foi possível ler o cadastro. Feche e tente de novo."}</p>;
  }

  if (foods.length === 0) {
    return <p className="px-5 py-6 text-sm text-muted-foreground sm:px-6">Nenhum alimento cadastrado. O assistente cadastra ao preencher uma dieta.</p>;
  }

  const wanted = normalizeLabel(search);
  const shown = foods.filter((food) => normalizeLabel(food.name).includes(wanted));
  const remove = async (id: string): Promise<DietActionResult> => {
    const result = await deleteFoodAction({ id });
    if (result.ok) await onDeleted();
    return result;
  };

  return (
    <>
      <div className="px-5 pt-4 sm:px-6">
        <input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Buscar alimento" placeholder="Buscar alimento" className={inputClass} data-testid="diet-foods-search" />
      </div>
      <ul className="min-h-0 divide-y divide-border/40 overflow-y-auto px-5 py-2 sm:px-6">
        {shown.length === 0 ? <li className="py-4 text-sm text-muted-foreground">Nenhum alimento com esse nome.</li> : null}
        {shown.map((food) => (
          <li key={food.id} className="flex items-start gap-3 py-3 text-xs" data-testid="diet-food">
            <div className="min-w-0 flex-1">
              <p className="text-sm">{food.name}</p>
              <p className="mt-0.5 text-[length:var(--fs-11)] text-muted-foreground">
                {SOURCE_LABELS[food.source]}: {food.sourceName}
              </p>
              <p className="mt-0.5 font-mono text-[length:var(--fs-11)] text-muted-foreground">
                {formatOneDecimal(food.proteinG)} P · {formatOneDecimal(food.carbsG)} C · {formatOneDecimal(food.fatG)} G
              </p>
            </div>
            <div className="flex shrink-0 items-start gap-1">
              <div className="text-right">
                <p className="font-mono text-sm whitespace-nowrap">{formatKcal(food.kcal)}</p>
                <p className="mt-0.5 text-[length:var(--fs-11)] text-muted-foreground">{food.plans.length === 0 ? "sem uso" : food.plans.length === 1 ? "em 1 dieta" : `em ${food.plans.length} dietas`}</p>
              </div>
              <div className="flex w-10 justify-end">
                {food.plans.length === 0 ? (
                  <DeleteRecordButton label={`Apagar o alimento ${food.name}`} title="Apagar alimento" description={`${food.name} sai do cadastro. Nenhuma dieta o usa. Não dá para desfazer.`} run={() => remove(food.id)} testId="diet-delete-food" />
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
