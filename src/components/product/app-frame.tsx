import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { AreaMenuButton, AreaSidebar } from "@/components/product/area-nav";
import { LiveRefresh } from "@/components/product/live-refresh";
import { parsePositionMemory, POSITION_MEMORY_COOKIE } from "@/components/product/position-memory";
import { PullToRefresh } from "@/components/product/pull-to-refresh";
import { TabViewport } from "@/components/product/tab-viewport";
import { getChangeVersion } from "@/modules/access/application/change-version";
import { getSessionAccess } from "@/modules/access/application/module-access";
import { AREA_CHOICES_COOKIE, areasFor, SIDEBAR_COOKIE, type PageKey } from "@/modules/access/domain/areas";

/**
 * Moldura comum das telas (specs 081 e 110). Todo usuário com sessão tem a
 * barra lateral à esquerda no computador, e o cabeçalho recebe o botão do menu
 * hambúrguer (`menu`) para o celular. Sem sessão (a página já teria
 * redirecionado), a moldura fica sem navegação.
 */
export async function AppFrame({
  page,
  header,
  children,
}: {
  /** A tela aberta: define a área aberta e o item preenchido da barra. */
  page: PageKey;
  /** Cabeçalho da tela, que recebe o botão do menu. */
  header: (menu: ReactNode | null) => ReactNode;
  children: ReactNode | ((menu: ReactNode | null) => ReactNode);
}) {
  const session = await getSessionAccess();

  if (!session) {
    return (
      <main className="app-canvas min-h-[100dvh] bg-background text-foreground">
        {header(null)}
        <TabViewport>{typeof children === "function" ? children(null) : children}</TabViewport>
      </main>
    );
  }

  const areas = areasFor(session.access.modules);
  // A versão dos dados com que esta tela foi montada, para o `LiveRefresh` saber se algo mudou depois (spec 122).
  const version = await getChangeVersion(session.user.id);
  const user = { name: session.user.name, email: session.user.email };
  const cookieStore = await cookies();
  const collapsed = cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed";
  const areaChoices = cookieStore.get(AREA_CHOICES_COOKIE)?.value ?? "";
  // O ativo aberto em Posições, para o menu voltar a ele (spec 110).
  const positionReturn = parsePositionMemory(cookieStore.get(POSITION_MEMORY_COOKIE)?.value, session.user.id);
  const menu = (
    <AreaMenuButton
      key="area-menu"
      areas={areas}
      page={page}
      user={user}
      positionReturn={positionReturn}
      areaChoices={areaChoices}
      className="lg:hidden"
    />
  );

  return (
    <div className="bg-background lg:flex">
      <AreaSidebar
        areas={areas}
        page={page}
        user={user}
        positionReturn={positionReturn}
        areaChoices={areaChoices}
        collapsed={collapsed}
      />
      <main className="app-canvas min-h-[100dvh] min-w-0 flex-1 bg-background text-foreground">
        {/* Relê a tela quando os dados mudam fora dela, pelo MCP ou por outro aparelho (spec 122). */}
        <LiveRefresh version={version} />
        {/* E o usuário também relê puxando a tela para baixo (spec 133). */}
        <PullToRefresh />
        {header(menu)}
        <TabViewport>{typeof children === "function" ? children(menu) : children}</TabViewport>
      </main>
    </div>
  );
}
