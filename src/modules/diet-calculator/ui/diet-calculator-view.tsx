"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { AdjustmentsButton } from "@/components/product/adjustments-button";
import { calculateTargets, completeWith, type FilledMacros } from "@/modules/diet-calculator/domain/macros";
import type { Coefficients } from "@/modules/diet-calculator/domain/parameters";
import { pt } from "@/modules/diet-calculator/ui/fields";
import {
  basisOf,
  DEFAULT_COEFFICIENTS_FORM,
  DEFAULT_PROFILE,
  EMPTY_PLAN,
  parseCoefficients,
  parseInteger,
  parseProfile,
  planMacros,
  profileWeight,
  sanitizeDraft,
  type Draft,
  type ProfileForm,
} from "@/modules/diet-calculator/ui/form-model";
import { PlanPanel } from "@/modules/diet-calculator/ui/plan-panel";
import { ProfilePanel } from "@/modules/diet-calculator/ui/profile-panel";
import { SettingsDialog } from "@/modules/diet-calculator/ui/settings-dialog";

// Calculadora de dieta (spec 135): a tela de metas do NutrIA, o TCC do usuário. O perfil dá a sugestão
// ("Calcular metas"); a meta e os gramas ficam editáveis, com o indicador "X de Y kcal". Tudo é conta no
// navegador; os campos ficam num rascunho local (`localStorage`).

/** Uma chave por conta: num navegador compartilhado, a próxima conta não vê o perfil da anterior. */
const draftKey = (userId: string) => `diet-calculator-draft:${userId}`;
const DEFAULT_DRAFT: Draft = { profile: DEFAULT_PROFILE, coefficients: DEFAULT_COEFFICIENTS_FORM, plan: EMPTY_PLAN };

function readDraft(key: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? sanitizeDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: Draft) {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Sem armazenamento (janela privada, site bloqueado): a tela funciona do mesmo jeito.
  }
}

const subscribeNothing = () => () => {};
const isClient = () => true;
const isServer = () => false;

/** Só dígitos, no máximo `max` deles: gramas e calorias são inteiros. */
const digits = (text: string, max: number) => text.replace(/\D/g, "").slice(0, max);

export function DietCalculatorView({ userId, menu }: { userId: string; menu?: ReactNode }) {
  const key = draftKey(userId);
  const [draft, setDraft] = useState<Draft>(DEFAULT_DRAFT);
  const [restored, setRestored] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const planRef = useRef<HTMLElement>(null);
  const hydrated = useSyncExternalStore(subscribeNothing, isClient, isServer);

  // O rascunho entra depois da hidratação, para o servidor e o navegador começarem iguais.
  useEffect(() => {
    const saved = readDraft(key);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ler o armazenamento do navegador só cabe depois de montar
    if (saved) setDraft(saved);
    setRestored(true);
  }, [key]);

  useEffect(() => {
    if (restored) writeDraft(key, draft);
  }, [draft, key, restored]);

  const { profile, coefficients, plan } = draft;
  const parsedProfile = useMemo(() => parseProfile(profile), [profile]);
  const parsedCoefficients = useMemo(() => parseCoefficients(coefficients), [coefficients]);
  const invalidCoefficients = useMemo(
    () => new Set<keyof Coefficients>(parsedCoefficients.kind === "invalid" ? parsedCoefficients.fields : []),
    [parsedCoefficients],
  );
  const currentBasis =
    parsedProfile.kind === "ready" && parsedCoefficients.kind === "ready"
      ? basisOf(parsedProfile.profile, parsedCoefficients.coefficients)
      : null;
  const stale = plan.basis !== null && currentBasis !== plan.basis;

  const setProfile = <K extends keyof ProfileForm>(field: K, value: ProfileForm[K]) => {
    setError(null);
    setDraft((previous) => ({ ...previous, profile: { ...previous.profile, [field]: value } }));
  };

  const setCoefficient = (key: keyof Coefficients, value: string) => {
    setError(null);
    setDraft((previous) => ({ ...previous, coefficients: { ...previous.coefficients, [key]: value.slice(0, 6) } }));
  };

  const calculate = () => {
    if (parsedProfile.kind !== "ready" || parsedCoefficients.kind !== "ready") return;

    const result = calculateTargets(parsedProfile.profile, parsedCoefficients.coefficients);

    if (!result.ok) {
      setError(
        `Proteína e gordura somam ${pt(result.proteinFatKcal)} kcal, acima da meta de ${pt(result.goalKcal)} kcal. Reduza os g/kg nos Ajustes.`,
      );
      return;
    }

    setError(null);
    setDraft((previous) => ({
      ...previous,
      plan: {
        bmr: result.bmr,
        tdee: result.tdee,
        goalKcal: String(result.goalKcal),
        protein: String(result.macros.protein),
        fat: String(result.macros.fat),
        carbs: String(result.macros.carbs),
        basis: basisOf(parsedProfile.profile, parsedCoefficients.coefficients),
      },
    }));

    // No celular as metas ficam abaixo do perfil: leva a tela até elas.
    if (window.matchMedia("(max-width: 1023px)").matches) {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      planRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    }
  };

  // Meta digitada à mão: os três macros são limpos para uma nova distribuição (decisão do usuário, como no NutrIA).
  const setGoal = (text: string) => {
    const goalKcal = digits(text, 5);
    setDraft((previous) =>
      goalKcal === previous.plan.goalKcal
        ? previous
        : { ...previous, plan: { ...previous.plan, goalKcal, protein: "", fat: "", carbs: "" } },
    );
  };

  // Gramas: não passam do que cabe na meta com os outros dois fixos, como no NutrIA.
  const setMacro = (key: keyof FilledMacros, text: string, limit: number | null) => {
    const typed = digits(text, 4);
    // Reduzir é sempre aceito, mesmo com um rascunho que já passava da meta.
    const current = parseInteger(plan[key]) ?? 0;
    const value =
      typed !== "" && limit !== null && Number(typed) > limit && Number(typed) > current ? String(Math.max(limit, current)) : typed;
    setDraft((previous) => ({ ...previous, plan: { ...previous.plan, [key]: value } }));
  };

  const complete = (key: keyof FilledMacros) => {
    const goalKcal = parseInteger(plan.goalKcal);
    if (goalKcal === null) return;
    const completed = completeWith(goalKcal, planMacros(plan), key);
    setDraft((previous) => ({ ...previous, plan: { ...previous.plan, [key]: String(completed[key] ?? "") } }));
  };

  return (
    <div
      data-testid="diet-calculator-view"
      data-hydrated={hydrated || undefined}
      className="relative mx-auto w-full max-w-[1472px] px-5 py-8 sm:px-7 sm:py-10 xl:px-12 xl:py-12"
    >
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />

      <header className="border-b border-border/70 pb-8">
        <div className="flex items-center gap-3">
          {menu}
          <p className="text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase">Ferramentas</p>
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <h1 className="text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">Calculadora de dieta</h1>
          <AdjustmentsButton onClick={() => setSettingsOpen(true)} testId="diet-settings" expanded={settingsOpen} />
        </div>
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
        <section aria-label="Perfil" className="premium-panel rounded-[24px] p-5 sm:p-7">
          <ProfilePanel
            profile={profile}
            onChange={setProfile}
            parsed={parsedProfile}
            stale={stale}
            coefficientsInvalid={parsedCoefficients.kind === "invalid"}
            error={error}
            onCalculate={calculate}
          />
        </section>
        <section ref={planRef} aria-label="Metas" className="premium-panel rounded-[24px] p-5 sm:p-7 lg:sticky lg:top-6">
          <PlanPanel
            plan={plan}
            weightKg={profileWeight(profile)}
            onGoalChange={setGoal}
            onMacroChange={setMacro}
            onComplete={complete}
          />
        </section>
      </div>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        coefficients={coefficients}
        invalid={invalidCoefficients}
        onChange={setCoefficient}
        onReset={() => {
          setError(null);
          setDraft((previous) => ({ ...previous, coefficients: DEFAULT_COEFFICIENTS_FORM }));
        }}
      />
    </div>
  );
}
