"use client";

import { CalculatorIcon } from "@phosphor-icons/react/dist/ssr";

import { Segmented } from "@/components/product/segmented";
import { Picker } from "@/components/ui/picker";
import { ACTIVITY_LEVELS, GOALS, PROFILE_LIMITS } from "@/modules/diet-calculator/domain/parameters";
import { FieldLabel, NumberField } from "@/modules/diet-calculator/ui/fields";
import type { ParsedProfile, ProfileField, ProfileForm } from "@/modules/diet-calculator/ui/form-model";
import { primaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

// O perfil da calculadora de dieta (spec 135): o que a fórmula de Mifflin–St Jeor pede, o nível de atividade e
// o objetivo. Mudar o perfil não mexe nas metas: o botão "Calcular metas" avisa e recalcula.

const ACTIVITY_OPTIONS = ACTIVITY_LEVELS.map((level) => ({ value: level.key, label: level.label, hint: level.hint }));

export function ProfilePanel({
  profile,
  onChange,
  parsed,
  stale,
  coefficientsInvalid,
  error,
  onCalculate,
}: {
  profile: ProfileForm;
  onChange: <K extends keyof ProfileForm>(field: K, value: ProfileForm[K]) => void;
  parsed: ParsedProfile;
  /** Já houve cálculo, e o perfil ou os ajustes mudaram desde então. */
  stale: boolean;
  coefficientsInvalid: boolean;
  error: string | null;
  onCalculate: () => void;
}) {
  const invalid = new Set<ProfileField>(parsed.kind === "incomplete" ? parsed.invalid : []);
  const ready = parsed.kind === "ready" && !coefficientsInvalid;
  const activity = ACTIVITY_LEVELS.find((level) => level.key === profile.activity);

  return (
    <div className="@container space-y-5">
      <h2 className="text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Perfil</h2>

      <FieldLabel label="Sexo">
        <Segmented
          stretch
          label="Sexo"
          testId="diet-sex"
          options={[
            { value: "male", label: "Masculino", testId: "diet-sex-male" },
            { value: "female", label: "Feminino", testId: "diet-sex-female" },
          ]}
          value={profile.sex}
          onChange={(value) => onChange("sex", value)}
        />
      </FieldLabel>

      <div className="grid grid-cols-1 gap-3 @sm:grid-cols-3">
        <NumberField
          label="Idade"
          unit="anos"
          value={profile.age}
          onChange={(value) => onChange("age", value)}
          invalid={invalid.has("age")}
          hint={invalid.has("age") ? `De ${PROFILE_LIMITS.age.min} a ${PROFILE_LIMITS.age.max} anos.` : undefined}
          testId="diet-age"
        />
        <NumberField
          label="Peso atual"
          unit="kg"
          decimal
          value={profile.weight}
          onChange={(value) => onChange("weight", value)}
          invalid={invalid.has("weight")}
          hint={invalid.has("weight") ? `De ${PROFILE_LIMITS.weightKg.min} a ${PROFILE_LIMITS.weightKg.max} kg.` : undefined}
          testId="diet-weight"
        />
        <NumberField
          label="Altura"
          unit="cm"
          value={profile.height}
          onChange={(value) => onChange("height", value)}
          invalid={invalid.has("height")}
          hint={invalid.has("height") ? `De ${PROFILE_LIMITS.heightCm.min} a ${PROFILE_LIMITS.heightCm.max} cm.` : undefined}
          testId="diet-height"
        />
      </div>

      <FieldLabel label="Nível de atividade" hint={activity ? `${activity.hint} · gasto = TMB × ${String(activity.factor).replace(".", ",")}` : undefined}>
        <Picker
          aria-label="Nível de atividade"
          data-testid="diet-activity"
          options={ACTIVITY_OPTIONS}
          value={profile.activity}
          onValueChange={(value) => {
            const level = ACTIVITY_LEVELS.find((item) => item.key === value);
            if (level) onChange("activity", level.key);
          }}
        />
      </FieldLabel>

      <FieldLabel label="Objetivo de peso">
        <Segmented
          stretch
          label="Objetivo"
          testId="diet-goal"
          options={GOALS.map((goal) => ({ value: goal.key, label: goal.label, testId: `diet-goal-${goal.key}` }))}
          value={profile.goal}
          onChange={(value) => onChange("goal", value)}
        />
      </FieldLabel>

      <div className="space-y-2 border-t border-border/60 pt-5">
        <button
          type="button"
          onClick={onCalculate}
          disabled={!ready}
          data-testid="diet-calculate"
          className={`${primaryButtonClass} w-full`}
        >
          <CalculatorIcon aria-hidden="true" size={15} weight="bold" />
          Calcular metas
        </button>
        {error ? (
          <p role="alert" data-testid="diet-error" className="text-[length:var(--fs-11)] leading-5 text-destructive">
            {error}
          </p>
        ) : coefficientsInvalid ? (
          <p role="alert" className="text-[length:var(--fs-11)] text-destructive">
            Há um valor fora da faixa nos Ajustes.
          </p>
        ) : stale && ready ? (
          <p role="status" data-testid="diet-stale" className="text-[length:var(--fs-11)] text-warning-foreground">
            O perfil ou os ajustes mudaram. Calcule de novo para atualizar as metas.
          </p>
        ) : parsed.kind === "incomplete" && parsed.missing.length > 0 ? (
          <p className="text-[length:var(--fs-11)] text-muted-foreground/80">Preencha idade, peso e altura para calcular.</p>
        ) : null}
      </div>
    </div>
  );
}
