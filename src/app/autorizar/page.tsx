import { CheckCircleIcon, LockSimpleIcon, WarningCircleIcon, XCircleIcon } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { headers } from "next/headers";

import { BrandMark } from "@/components/product/brand-mark";
import { Badge } from "@/components/product/badge";
import { buttonVariants } from "@/components/ui/button";
import { getPrismaClient } from "@/lib/prisma";
import { readUserAccess } from "@/modules/access/application/module-access";
import { requireSessionUser } from "@/modules/auth/session";
import { readAuthorizeParams } from "@/modules/mcp/application/authorize-params";
import { checkAuthorizeRequest } from "@/modules/mcp/application/oauth";
import { requestOrigin } from "@/modules/mcp/application/origin";
import { AREA_LABELS } from "@/modules/mcp/domain/catalog";
import { areasForModules } from "@/modules/mcp/application/tables";
import { scopeAllows, WRITE_SCOPE } from "@/modules/mcp/domain/tokens";

import { decideAuthorization } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Autorizar acesso",
  // Quem abre este link não deve deixar o endereço (com o desafio PKCE) em referências.
  referrer: "no-referrer",
  robots: { index: false },
};

const CANNOT_READ_ONLY = ["Alterar, apagar ou lançar qualquer dado", "Ver senhas, sessões ou o conteúdo dos PDFs anexados", "Ver dados de outras contas"];
// Com a escrita oferecida (spec 111), o que continua fora é o que nunca passa pelo MCP.
const CANNOT_WITH_WRITE = [
  "Mudar acessos, senhas ou as conexões com assistentes",
  "Ver senhas, sessões ou o conteúdo dos PDFs anexados",
  "Ver dados de outras contas",
];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="app-canvas grid min-h-[100dvh] place-items-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-[420px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandMark />
          <h1 className="mt-5 text-xl font-semibold tracking-[-0.03em]">Autorizar acesso</h1>
        </div>
        <div className="rounded-2xl border border-border bg-card/80 p-6 shadow-2xl backdrop-blur">{children}</div>
      </div>
    </main>
  );
}

/**
 * Tela de consentimento do MCP (spec 109): o assistente (Claude, ChatGPT) pede para ler os dados da conta e, quando o cliente
 * aceita a escrita (spec 111), o usuário escolhe aqui se ele também pode alterá-los. Fica atrás do
 * login do app; sem sessão, o `proxy.ts` leva a /entrar e volta para cá.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSessionUser();
  const raw = await searchParams;
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      search.set(key, value);
    }
  }

  const origin = requestOrigin({ headers: await headers() });
  const check = origin ? await checkAuthorizeRequest(readAuthorizeParams(search), origin) : null;

  if (!check || (!check.ok && check.kind === "page")) {
    return (
      <Shell>
        <div className="flex flex-col items-center text-center">
          <WarningCircleIcon aria-hidden="true" className="text-destructive" size={28} weight="duotone" />
          <p role="alert" className="mt-3 text-sm text-muted-foreground">
            {check && !check.ok && check.kind === "page" ? check.message : "Este endereço não é aceito para autorizar acessos."}
          </p>
        </div>
      </Shell>
    );
  }

  if (!check.ok) {
    return (
      <Shell>
        <div className="flex flex-col items-center text-center">
          <WarningCircleIcon aria-hidden="true" className="text-destructive" size={28} weight="duotone" />
          <p role="alert" className="mt-3 text-sm text-muted-foreground">
            O pedido de acesso é inválido: {check.description}
          </p>
        </div>
      </Shell>
    );
  }

  const { request } = check;
  const prisma = getPrismaClient();
  const access = prisma ? await readUserAccess(prisma, user.id) : { modules: [], roles: [] };
  const areas = areasForModules(access.modules).filter((area) => area !== "mercado");
  const returnHost = new URL(request.redirectUri).host;
  const offersWrite = scopeAllows(request.scope, WRITE_SCOPE);

  return (
    <Shell>
      <p className="text-sm text-muted-foreground">
        <strong className="font-semibold text-foreground">{request.clientName}</strong> quer se conectar à conta{" "}
        <strong className="font-semibold break-all text-foreground">{user.email}</strong>{" "}
        {offersWrite
          ? "para consultar os seus dados e, se você permitir, lançar e alterar informações."
          : "para consultar os seus dados e ajudar nas decisões financeiras."}
      </p>

      <div className="mt-5 flex items-center gap-2">
        <Badge tone="primary">{offersWrite ? "Leitura" : "Somente leitura"}</Badge>
        {offersWrite ? null : <span className="text-[length:var(--fs-11)] text-muted-foreground">Nada é alterado.</span>}
      </div>

      <section aria-labelledby="can-title" className="mt-5">
        <h2 id="can-title" className="text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          Poderá ler
        </h2>
        <ul className="mt-2 space-y-1.5 text-sm">
          {areas.map((area) => (
            <li key={area} className="flex items-center gap-2">
              <CheckCircleIcon aria-hidden="true" className="shrink-0 text-primary" size={16} weight="duotone" />
              {AREA_LABELS[area]}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="cannot-title" className="mt-5">
        <h2 id="cannot-title" className="text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          Não poderá
        </h2>
        <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
          {(offersWrite ? CANNOT_WITH_WRITE : CANNOT_READ_ONLY).map((item) => (
            <li key={item} className="flex items-center gap-2">
              <XCircleIcon aria-hidden="true" className="shrink-0" size={16} weight="duotone" />
              {item}
            </li>
          ))}
        </ul>
      </section>

      <form action={decideAuthorization} className="mt-6">
        <input type="hidden" name="query" value={search.toString()} />
        {offersWrite ? (
          <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-background/50 p-3.5">
            <input
              type="checkbox"
              name="escrita"
              defaultChecked={request.writeByDefault}
              className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">Permitir que o assistente também altere meus dados</span>
              <span className="mt-0.5 block text-[length:var(--fs-11)] text-muted-foreground">
                Lançar aportes, gastos e recebimentos e editar o que já existe. O que apaga só acontece depois de uma confirmação
                sua no chat. Desmarcado, ele apenas lê.
              </span>
            </span>
          </label>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          {/* Botões nativos: o `Button` do app é de cliente e recebe função em `className`. */}
          <button type="submit" name="decision" value="deny" className={buttonVariants({ variant: "outline", size: "lg", className: "h-10 w-full" })}>
            Negar
          </button>
          <button type="submit" name="decision" value="allow" className={buttonVariants({ size: "lg", className: "h-10 w-full" })}>
            Autorizar
          </button>
        </div>
      </form>

      <p className="mt-4 text-[length:var(--fs-11)] font-medium text-warning-foreground">
        Autorize só se foi você quem acabou de pedir esta conexão. Se chegou aqui por um link de alguém, feche esta página.
      </p>

      <p className="mt-3 flex items-start gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
        <LockSimpleIcon aria-hidden="true" className="mt-px shrink-0" size={12} />
        <span>
          Depois de autorizar, o navegador volta para <span className="font-mono">{returnHost}</span>. Você pode desconectar a qualquer
          momento em Configuração.
        </span>
      </p>
    </Shell>
  );
}
