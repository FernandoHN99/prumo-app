"use client";

import { CircleNotchIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { authClient } from "@/modules/auth/auth-client";
import { checkNewPassword, MIN_PASSWORD_LENGTH } from "@/modules/auth/password-rules";
import { describeAuthError } from "@/modules/auth/ui/auth-messages";
import { useHydrated } from "@/modules/auth/ui/use-hydrated";
import { Field, inputClass, primaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

/**
 * Link vencido, usado ou inventado: leva a pedir outro. Fica aqui, e não na página
 * (componente de servidor), porque `primaryButtonClass` vem de um módulo de cliente.
 */
export function InvalidResetLink() {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold tracking-[-0.01em]">Link inválido ou expirado</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          O link de redefinição vale por 1 hora e só pode ser usado uma vez. Peça um novo para continuar.
        </p>
      </div>
      <Link href="/entrar?esqueci=1" className={`${primaryButtonClass} w-full`}>
        Pedir um novo link
      </Link>
    </div>
  );
}

/**
 * Nova senha, digitada duas vezes (spec 106). O token vem do link do e-mail; ele vale
 * uma vez só, então um erro de token leva a pedir outro link em vez de tentar de novo.
 *
 * Como no formulário de entrada, `method="post"` e o botão desabilitado até hidratar impedem que um
 * envio nativo antes do `onSubmit` troque o `?token=` da URL pelas senhas digitadas.
 */
export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const confirmation = String(form.get("confirmation") ?? "");

    const problem = checkNewPassword(password, confirmation);
    if (problem) {
      setError(problem);
      return;
    }

    setPending(true);
    setError(null);

    const result = await authClient.resetPassword({ newPassword: password, token });

    if (result.error) {
      setError(describeAuthError(result.error, "Não foi possível trocar a senha agora. Tente de novo."));
      setPending(false);
      return;
    }

    router.replace("/entrar?senha=redefinida");
    router.refresh();
  }

  return (
    <form method="post" onSubmit={submit} className="space-y-4" noValidate>
      <div className="space-y-1">
        <h2 className="text-sm font-semibold tracking-[-0.01em]">Escolha uma nova senha</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Use pelo menos {MIN_PASSWORD_LENGTH} caracteres e digite a mesma senha nos dois campos.
        </p>
      </div>

      <Field label="Nova senha">
        <input
          aria-label="Nova senha"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          className={inputClass}
        />
      </Field>
      <Field label="Repita a nova senha">
        <input
          aria-label="Repita a nova senha"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          className={inputClass}
        />
      </Field>

      {error ? (
        <p role="alert" className="text-xs leading-relaxed text-destructive">
          {error}
        </p>
      ) : null}

      <button type="submit" disabled={pending || !hydrated} className={`${primaryButtonClass} w-full`}>
        {pending ? <CircleNotchIcon aria-hidden="true" size={14} className="animate-spin" /> : null}
        Salvar nova senha
      </button>
    </form>
  );
}
