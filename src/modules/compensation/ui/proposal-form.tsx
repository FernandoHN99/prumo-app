"use client";

import {
  ArrowsLeftRightIcon,
  CheckCircleIcon,
  CoinsIcon,
  ForkKnifeIcon,
  GiftIcon,
  HeartbeatIcon,
  TrendUpIcon,
  WalletIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { tv } from "tailwind-variants";

import { AmountField, NumberField, SalaryField, type FormApi } from "@/modules/compensation/ui/fields";

// O formulário da calculadora CLT × PJ (spec 114): só "Salário e benefícios", com a CLT à esquerda e o PJ
// à direita. O lado escolhido em "Partir de" é a origem e o outro só aparece no resultado. Os ajustes ficam
// no modal de `settings-dialog.tsx`, que o botão "Ajustes" do topo abre; este painel não muda.

// Cada assunto é um bloco com o título em menta, ícone e fundo discreto, para que os rótulos se achem
// de relance (pedido do usuário, 2026-11-17).
const benefitRow = tv({
  slots: {
    root: "min-w-0 rounded-xl border border-primary/20 bg-primary/[0.05] p-3",
    legend: "mb-2 inline-flex items-center gap-1.5 text-[length:var(--fs-10)] font-semibold tracking-[0.12em] text-primary uppercase",
  },
});

export function ProposalForm({ api }: { api: FormApi }) {
  return <MainView api={api} />;
}

function MainView({ api }: { api: FormApi }) {
  const { form } = api;

  return (
    <div data-testid="main-view" className="space-y-5">
      <p className="text-[length:var(--fs-11)] text-muted-foreground">
        Preencha o lado escolhido em “Partir de”; o outro é calculado. O que a CLT dá por lei fica travado, à esquerda.
      </p>
      <BenefitRow
        title="Salário mensal"
        icon={<WalletIcon aria-hidden="true" size={14} weight="duotone" />}
        hint={form.origin === "pj" ? "No PJ, bruto é o valor da nota; líquido, o que sobra por mês depois de impostos e custos." : undefined}
        grid={false}
        testId="salary-block"
      >
        {form.origin === "clt" ? (
          <SalaryField
            label="Salário da CLT"
            ariaLabel={form.cltBasis === "gross" ? "Salário bruto mensal (CLT)" : "Salário líquido mensal (CLT)"}
            basis={form.cltBasis}
            onBasis={(value) => api.set("cltBasis", value)}
            basisLabel="Valor informado da CLT"
            value={form.cltAmount}
            onChange={(text) => api.set("cltAmount", text)}
            invalid={api.invalid.has("cltAmount")}
            testId="salary-clt"
          />
        ) : (
          <SalaryField
            label="Valor do PJ"
            ariaLabel={form.pjBasis === "gross" ? "Valor da nota por mês (PJ)" : "Líquido por mês (PJ)"}
            basis={form.pjBasis}
            onBasis={(value) => api.set("pjBasis", value)}
            basisLabel="Valor informado do PJ"
            value={form.pjInvoice}
            onChange={(text) => api.set("pjInvoice", text)}
            invalid={api.invalid.has("pjInvoice")}
            testId="salary-pj"
          />
        )}
      </BenefitRow>
      <BenefitRow title="VA / VR por mês" icon={<ForkKnifeIcon aria-hidden="true" size={14} weight="duotone" />}>
        <AmountField api={api} field="cltMeal" label="CLT" ariaLabel="VA/VR da CLT por mês" />
        <AmountField api={api} field="pjMeal" label="PJ" ariaLabel="VA/VR do PJ por mês" />
      </BenefitRow>
      <BenefitRow
        title="Plano de saúde por mês"
        hint="O valor que o plano teria para você."
        icon={<HeartbeatIcon aria-hidden="true" size={14} weight="duotone" />}
      >
        <AmountField api={api} field="cltHealth" label="CLT" ariaLabel="Plano de saúde da CLT por mês" />
        <AmountField api={api} field="pjHealth" label="PJ" ariaLabel="Plano de saúde do PJ por mês" />
      </BenefitRow>
      <BenefitRow title="Outros benefícios por mês" icon={<GiftIcon aria-hidden="true" size={14} weight="duotone" />}>
        <AmountField api={api} field="cltOther" label="CLT" ariaLabel="Outros benefícios da CLT por mês" />
        <AmountField api={api} field="pjOther" label="PJ" ariaLabel="Outros benefícios do PJ por mês" />
      </BenefitRow>
      <BenefitRow title="Bônus por ano, já líquido" icon={<CoinsIcon aria-hidden="true" size={14} weight="duotone" />}>
        <AmountField api={api} field="cltBonus" label="CLT" ariaLabel="Bônus anual líquido da CLT" />
        <AmountField api={api} field="pjBonus" label="PJ" ariaLabel="Bônus anual líquido do PJ" />
      </BenefitRow>
      <BenefitRow title="Reajuste por ano" icon={<TrendUpIcon aria-hidden="true" size={14} weight="duotone" />}>
        <NumberField api={api} field="cltRaise" label="CLT" unit="%" decimal ariaLabel="Reajuste anual da CLT" />
        <NumberField api={api} field="pjRaise" label="PJ" unit="%" decimal ariaLabel="Reajuste anual do PJ" />
      </BenefitRow>
      <BenefitRow
        title="Só na CLT e só no PJ"
        icon={<ArrowsLeftRightIcon aria-hidden="true" size={14} weight="duotone" />}
        grid={false}
      >
        <div className="space-y-4">
          <SideRow title="Plano de saúde no holerite">
            <AmountField
              api={api}
              field="cltDiscount"
              label="CLT: desconto do plano"
              ariaLabel="Desconto do plano de saúde no holerite por mês"
            />
            <FixedCell label="PJ" text="Não se aplica" />
          </SideRow>
          <SideRow title="13º salário">
            <FixedCell label="CLT" text="Por lei" given />
            <NumberField
              api={api}
              field="pjExtra"
              label="PJ: notas extras por ano"
              unit="notas"
              decimal
              ariaLabel="Notas extras por ano do PJ (13º)"
            />
          </SideRow>
          <SideRow title="Férias">
            <FixedCell label="CLT" text="30 dias com 1/3, por lei" given />
            <NumberField
              api={api}
              field="pjPaidDays"
              label="PJ: dias pagos"
              unit="dias"
              ariaLabel="Dias de férias que o PJ paga por ano"
            />
          </SideRow>
          <SideRow title="FGTS">
            <FixedCell label="CLT" text="8% ao mês, por lei" given />
            <FixedCell label="PJ" text="Não há" />
          </SideRow>
        </div>
      </BenefitRow>
    </div>
  );
}

function BenefitRow({
  title,
  hint,
  icon,
  grid = true,
  testId = "benefit-row",
  children,
}: {
  title: string;
  hint?: string;
  icon: ReactNode;
  /** Em duas colunas, CLT à esquerda e PJ à direita; `false` deixa o conteúdo montar o próprio arranjo. */
  grid?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const slots = benefitRow();

  return (
    <fieldset className={slots.root()} data-testid={testId}>
      <legend className="p-0">
        <span className={slots.legend()}>
          {icon}
          {title}
        </span>
      </legend>
      {grid ? <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">{children}</div> : children}
      {hint ? <p className="mt-1 text-[length:var(--fs-11)] text-muted-foreground/80">{hint}</p> : null}
    </fieldset>
  );
}

/** Um assunto com a CLT à esquerda e o PJ à direita, com um subtítulo. */
function SideRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[length:var(--fs-11)] font-medium text-foreground/80">{title}</p>
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">{children}</div>
    </div>
  );
}

/** O que não se preenche: o direito da CLT dado por lei (`given`) ou o que não existe no outro lado. */
function FixedCell({ label, text, given = false }: { label: string; text: string; given?: boolean }) {
  return (
    <div className="min-w-0">
      <span className="mb-1.5 block text-[length:var(--fs-11)] font-medium text-muted-foreground">{label}</span>
      <span
        data-testid={given ? "law-cell" : undefined}
        className="flex min-h-9 items-center gap-1.5 rounded-lg border border-dashed border-border px-2.5 text-xs text-muted-foreground"
      >
        {given ? <CheckCircleIcon aria-hidden="true" size={14} weight="duotone" className="shrink-0 text-primary" /> : null}
        {text}
      </span>
    </div>
  );
}
