import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { BrandMark } from "@/components/product/brand-mark";
import { isEmailConfigured } from "@/lib/email";
import { getSessionUser } from "@/modules/auth/session";
import { SignInForm } from "@/modules/auth/ui/sign-in-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Entrar",
};

/** Só endereços do próprio app: um `para` externo levaria o usuário embora. */
function safeTarget(value: string | undefined) {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/entrar") ? value : "/";
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ para?: string; senha?: string; esqueci?: string }>;
}) {
  const { para, senha, esqueci } = await searchParams;
  const canResetPassword = isEmailConfigured();
  const target = safeTarget(para);

  if (await getSessionUser()) {
    redirect(target);
  }

  return (
    <main className="app-canvas grid min-h-[100dvh] place-items-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandMark />
          <h1 className="mt-5 text-xl font-semibold tracking-[-0.03em]">Prumo</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Entre para ver a sua carteira.</p>
        </div>
        <div className="rounded-2xl border border-border bg-card/80 p-6 shadow-2xl backdrop-blur">
          <SignInForm
            redirectTo={target}
            canResetPassword={canResetPassword}
            startOnForgot={canResetPassword && esqueci === "1"}
            notice={senha === "redefinida" ? "Senha redefinida. Entre com a nova senha." : undefined}
          />
        </div>
      </div>
    </main>
  );
}
