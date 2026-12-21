"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { requireSessionUser } from "@/modules/auth/session";
import { readAuthorizeParams } from "@/modules/mcp/application/authorize-params";
import { checkAuthorizeRequest, errorReturnUrl, issueAuthorizationCode } from "@/modules/mcp/application/oauth";
import { requestOrigin } from "@/modules/mcp/application/origin";

// Resposta do usuário na tela de consentimento (spec 109). O pedido é conferido de novo
// aqui, com a sessão do servidor: o formulário só repassa a query original, e a
// autorização é sempre da conta da sessão.
export async function decideAuthorization(formData: FormData) {
  const user = await requireSessionUser();
  const origin = requestOrigin({ headers: await headers() });
  const query = formData.get("query");

  if (!origin || typeof query !== "string") {
    redirect("/");
  }

  const check = await checkAuthorizeRequest(readAuthorizeParams(query), origin);

  if (!check.ok) {
    redirect(
      check.kind === "redirect"
        ? errorReturnUrl(check.redirectUri, check.state, check.error, check.description, origin)
        : "/",
    );
  }

  if (formData.get("decision") !== "allow") {
    redirect(errorReturnUrl(check.request.redirectUri, check.request.state, "access_denied", "O usuário negou o acesso.", origin));
  }

  // A caixa "permitir alterar" (spec 111) só vale se o cliente pediu a escrita; sem ela, o código dá só leitura.
  redirect(await issueAuthorizationCode(user.id, check.request, origin, formData.get("escrita") === "on"));
}
