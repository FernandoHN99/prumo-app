"use client";

import { useRouter } from "next/navigation";

import { Picker } from "@/components/ui/picker";
import { Field } from "@/modules/portfolio/ui/edit-dialogs";

// Os dois check-ins da Comparação (spec 137): escolher um troca o endereço (`?a=` e `?b=`), que a página lê.

export function ComparePickers({ options, a, b }: { options: { value: string; label: string }[]; a: string | null; b: string | null }) {
  const router = useRouter();
  const go = (nextA: string | null, nextB: string | null) => {
    const params = new URLSearchParams();
    if (nextA) params.set("a", nextA);
    if (nextB) params.set("b", nextB);
    router.push(`/dieta/comparacao?${params.toString()}`);
  };

  return (
    <section aria-label="Escolher check-ins" className="premium-panel mt-6 grid gap-4 rounded-[24px] p-5 sm:grid-cols-2 sm:p-7">
      <Field label="Check-in A">
        <Picker options={options} value={a} onValueChange={(value) => go(value, b)} placeholder="Escolha um check-in" inputClassName="text-ellipsis" aria-label="Check-in A" />
      </Field>
      <Field label="Check-in B">
        <Picker options={options} value={b} onValueChange={(value) => go(a, value)} placeholder="Escolha um check-in" inputClassName="text-ellipsis" aria-label="Check-in B" />
      </Field>
    </section>
  );
}
