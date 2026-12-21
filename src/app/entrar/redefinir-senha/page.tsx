import type { Metadata } from "next";

import { BrandMark } from "@/components/product/brand-mark";
import { InvalidResetLink, ResetPasswordForm } from "@/modules/auth/ui/reset-password-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Nova senha",
  // O token do link está na URL: nada dela deve vazar para outro site pelo Referer.
  referrer: "no-referrer",
};

/**
 * Destino do link do e-mail de redefinição (spec 106). A biblioteca confere o token e
 * redireciona para cá com `?token=` (válido) ou `?error=INVALID_TOKEN`. Fica sob `/entrar`
 * para o `proxy.ts` deixar passar quem ainda não tem sessão. A troca em si é conferida de
 * novo no servidor, que consome o token.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  const { token, error } = await searchParams;
  const valid = Boolean(token) && !error;

  return (
    <main className="app-canvas grid min-h-[100dvh] place-items-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandMark />
          <h1 className="mt-5 text-xl font-semibold tracking-[-0.03em]">Prumo</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Nova senha da sua conta.</p>
        </div>
        <div className="rounded-2xl border border-border bg-card/80 p-6 shadow-2xl backdrop-blur">
          {valid && token ? <ResetPasswordForm token={token} /> : <InvalidResetLink />}
        </div>
      </div>
    </main>
  );
}
