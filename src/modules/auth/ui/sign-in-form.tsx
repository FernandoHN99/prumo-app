"use client";

import { CircleNotchIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { authClient } from "@/modules/auth/auth-client";
import { MIN_PASSWORD_LENGTH } from "@/modules/auth/password-rules";
import { describeAuthError } from "@/modules/auth/ui/auth-messages";
import { useHydrated } from "@/modules/auth/ui/use-hydrated";
import { Field, inputClass, primaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

type Mode = "sign-in" | "sign-up" | "forgot";

/** Tela de nova senha (app/entrar/redefinir-senha): o link do e-mail volta para ela com `?token=`. */
const RESET_PASSWORD_PATH = "/entrar/redefinir-senha";

/**
 * Entrar, criar conta ou pedir o link de nova senha (specs 050 e 106). Depois de
 * entrar, volta ao endereço pedido. Os campos não são controlados: um gerenciador
 * de senhas pode preenchê-los antes de a página ficar interativa, e o envio lê o
 * que estiver neles.
 *
 * Antes de hidratar, o `<form>` é HTML puro e o `onSubmit` não existe. Duas travas
 * impedem que um envio nesse intervalo leve e-mail e senha para a URL (histórico,
 * logs, Referer): `method="post"` (sem `action`, o POST volta à própria página, com o
 * `?para=` e sem ler o corpo) e o botão desabilitado até `useHydrated`.
 */
export function SignInForm({
  redirectTo,
  canResetPassword,
  startOnForgot = false,
  notice,
}: {
  redirectTo: string;
  /** Só há "Esqueci minha senha" quando o envio de e-mails está configurado. */
  canResetPassword: boolean;
  /** Abre já no pedido do link, como no "Pedir um novo link" de um link vencido. */
  startOnForgot?: boolean;
  /** Aviso de sucesso vindo da tela anterior, como "Senha redefinida". */
  notice?: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [mode, setMode] = useState<Mode>(startOnForgot ? "forgot" : "sign-in");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setSentTo(null);
  }

  async function requestReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();

    if (!email) {
      setError("Digite o e-mail da sua conta.");
      return;
    }

    setPending(true);
    setError(null);

    const result = await authClient.requestPasswordReset({ email, redirectTo: RESET_PASSWORD_PATH });

    setPending(false);

    if (result.error) {
      setError(describeAuthError(result.error, "Não foi possível enviar o link agora. Tente de novo."));
      return;
    }

    setSentTo(email);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");

    if (!email || !password || (mode === "sign-up" && !name)) {
      setError(mode === "sign-up" ? "Preencha nome, e-mail e senha." : "Preencha e-mail e senha.");
      return;
    }

    setPending(true);
    setError(null);

    const result =
      mode === "sign-in"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ name, email, password });

    if (result.error) {
      setError(describeAuthError(result.error));
      setPending(false);
      return;
    }

    router.replace(redirectTo);
    router.refresh();
  }

  if (mode === "forgot") {
    return (
      <form method="post" onSubmit={requestReset} className="space-y-4" noValidate>
        <div className="space-y-1">
          <h2 className="text-sm font-semibold tracking-[-0.01em]">Redefinir a senha</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Digite o e-mail da sua conta. Enviamos um link para você escolher uma nova senha.
          </p>
        </div>

        {sentTo ? (
          <p
            role="status"
            className="rounded-lg border border-success bg-success px-3 py-2.5 text-xs leading-relaxed text-success-foreground"
          >
            Se existir uma conta para {sentTo}, o link já está a caminho. Ele vale por 1 hora; veja também a caixa de
            spam.
          </p>
        ) : (
          <>
            <Field label="E-mail">
              <input
                aria-label="E-mail"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                required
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
              Enviar link
            </button>
          </>
        )}

        <p className="text-center text-xs text-muted-foreground">
          <button
            type="button"
            onClick={() => switchMode("sign-in")}
            className="font-medium text-primary outline-none hover:underline focus-visible:underline"
          >
            Voltar para entrar
          </button>
        </p>
      </form>
    );
  }

  const signingUp = mode === "sign-up";

  return (
    <form method="post" onSubmit={submit} className="space-y-4" noValidate>
      {notice ? (
        <p
          role="status"
          className="rounded-lg border border-success bg-success px-3 py-2.5 text-xs leading-relaxed text-success-foreground"
        >
          {notice}
        </p>
      ) : null}
      {signingUp ? (
        <Field label="Nome">
          <input
            aria-label="Nome"
            name="name"
            autoComplete="name"
            required
            className={inputClass}
          />
        </Field>
      ) : null}
      <Field label="E-mail">
        <input
          aria-label="E-mail"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          className={inputClass}
        />
      </Field>
      <Field label="Senha">
        <input
          aria-label="Senha"
          name="password"
          type="password"
          autoComplete={signingUp ? "new-password" : "current-password"}
          required
          minLength={signingUp ? MIN_PASSWORD_LENGTH : undefined}
          className={inputClass}
        />
      </Field>

      {!signingUp && canResetPassword ? (
        <p className="-mt-1 text-right text-xs">
          <button
            type="button"
            onClick={() => switchMode("forgot")}
            className="font-medium text-muted-foreground outline-none hover:text-primary hover:underline focus-visible:underline"
          >
            Esqueci minha senha
          </button>
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs leading-relaxed text-destructive">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending || !hydrated}
        className={`${primaryButtonClass} w-full`}
      >
        {pending ? <CircleNotchIcon aria-hidden="true" size={14} className="animate-spin" /> : null}
        {signingUp ? "Criar conta" : "Entrar"}
      </button>

      <p className="text-center text-xs text-muted-foreground">
        {signingUp ? "Já tem conta?" : "Ainda não tem conta?"}{" "}
        <button
          type="button"
          onClick={() => switchMode(signingUp ? "sign-in" : "sign-up")}
          className="font-medium text-primary outline-none hover:underline focus-visible:underline"
        >
          {signingUp ? "Entrar" : "Criar conta"}
        </button>
      </p>
    </form>
  );
}
