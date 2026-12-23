"use client";

import { Drawer } from "@base-ui/react/drawer";
import {
  BarbellIcon,
  CaretDownIcon,
  CaretRightIcon,
  ChartLineUpIcon,
  ChartPieSliceIcon,
  ArrowsLeftRightIcon,
  CalendarCheckIcon,
  CircleNotchIcon,
  ClockCountdownIcon,
  ForkKnifeIcon,
  GearSixIcon,
  HeartbeatIcon,
  ListBulletsIcon,
  ListIcon,
  PiggyBankIcon,
  PersonSimpleRunIcon,
  PillIcon,
  TrendUpIcon,
  ScalesIcon,
  SidebarSimpleIcon,
  SignOutIcon,
  UserCircleIcon,
  UsersThreeIcon,
  WalletIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react/dist/lib/types";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState, useSyncExternalStore } from "react";

import { BrandMark } from "@/components/product/brand-mark";
import { showAppToast } from "@/components/product/app-toaster";
import { navRow, navRowIcon, navRowMark } from "@/components/product/nav-row";
import { positionsReturn, type PositionReturn } from "@/components/product/position-memory";
import { confirmDiscardChanges } from "@/components/product/unsaved-changes";
import { cn } from "@/lib/utils";
import {
  AREA_CHOICES_COOKIE,
  areaOfPage,
  parseAreaChoices,
  serializeAreaChoices,
  SETTINGS_PAGE,
  SIDEBAR_COOKIE,
  type AppArea,
  type AppPage,
  type AreaKey,
  type PageKey,
} from "@/modules/access/domain/areas";
import { authClient } from "@/modules/auth/auth-client";

// Navegação do app (specs 081 e 110): barra lateral no computador (a partir de
// 1024 px), recolhível, e menu hambúrguer no celular. Ela mostra as áreas do
// grupo Finanças e, na área aberta, as telas dela; a Configuração é a
// engrenagem do rodapé, ao lado da conta. É o único menu: não há abas no topo. As áreas e telas
// vêm do servidor, já filtradas pelas concessões do usuário.

const AREA_ICONS: Record<AreaKey, Icon> = {
  investments: ChartLineUpIcon,
  income: WalletIcon,
  medications: PillIcon,
  diet: BarbellIcon,
  training: PersonSimpleRunIcon,
  recovery: HeartbeatIcon,
  "clt-pj": ScalesIcon,
  "diet-calculator": ForkKnifeIcon,
};

const PAGE_ICONS: Record<PageKey, Icon> = {
  overview: ChartPieSliceIcon,
  positions: ListBulletsIcon,
  pension: PiggyBankIcon,
  projection: TrendUpIcon,
  "family-expenses": UsersThreeIcon,
  income: ChartPieSliceIcon,
  overtime: ClockCountdownIcon,
  medications: PillIcon,
  "diet-overview": ChartLineUpIcon,
  "diet-checkins": CalendarCheckIcon,
  "diet-compare": ArrowsLeftRightIcon,
  "training-overview": ChartLineUpIcon,
  "training-list": ListBulletsIcon,
  recovery: HeartbeatIcon,
  "clt-pj": ScalesIcon,
  "diet-calculator": ForkKnifeIcon,
  settings: GearSixIcon,
};

type AreaNavProps = {
  areas: readonly AppArea[];
  /** A tela aberta; define qual área fica aberta e qual item fica preenchido. */
  page: PageKey;
  user: { name: string; email: string };
  /** O ativo aberto em Posições, a que o item "Posições" volta (spec 110). */
  positionReturn?: PositionReturn | null;
  /** O cookie das áreas abertas, lido no servidor (spec 129). */
  areaChoices: string;
};

// A barra e a gaveta leem a mesma escolha de áreas abertas, direto do cookie.
const areaChoiceListeners = new Set<() => void>();

function subscribeAreaChoices(listener: () => void) {
  areaChoiceListeners.add(listener);
  return () => void areaChoiceListeners.delete(listener);
}

function readAreaChoices() {
  const entry = document.cookie.split("; ").find((item) => item.startsWith(`${AREA_CHOICES_COOKIE}=`));
  return entry?.slice(AREA_CHOICES_COOKIE.length + 1) ?? "";
}

function useAreaChoices(initial: string) {
  const choices = parseAreaChoices(useSyncExternalStore(subscribeAreaChoices, readAreaChoices, () => initial));

  const setOpen = (area: AreaKey, open: boolean) => {
    const next = serializeAreaChoices(new Map(choices).set(area, open));
    document.cookie = `${AREA_CHOICES_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    areaChoiceListeners.forEach((listener) => listener());
  };

  return { choices, setOpen };
}

// Investimentos guarda a competência aberta, e Recebimentos o ano, ao trocar de
// tela dentro da mesma área; vindo de outra área, o endereço é o de sempre.
const MONTH_PAGES: ReadonlySet<PageKey> = new Set(["overview", "positions", "settings"]);
const YEAR_PAGES: ReadonlySet<PageKey> = new Set(["income", "overtime"]);

function useNavHref(current: PageKey, memory?: PositionReturn | null) {
  const params = useSearchParams();
  const month = params.get("mes");
  const year = params.get("ano");
  // Posições volta ao ativo em que o usuário estava, enquanto a competência for a
  // mesma; mudando o mês no caminho, ela recomeça na lista dele.
  const back = positionsReturn(memory, current, month);

  const hrefOf = (target: AppPage) => {
    if (target.key === "positions" && back) return back.href;
    if (month && MONTH_PAGES.has(current) && MONTH_PAGES.has(target.key)) return `${target.href}?mes=${month}`;
    if (year && YEAR_PAGES.has(current) && YEAR_PAGES.has(target.key)) return `${target.href}?ano=${year}`;
    return target.href;
  };

  return { hrefOf, back };
}

function groupsOf(areas: readonly AppArea[]) {
  const groups = new Map<string, AppArea[]>();

  for (const area of areas) {
    groups.set(area.group, [...(groups.get(area.group) ?? []), area]);
  }

  return [...groups.entries()];
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <BrandMark size="sm" />
      <span className={cn("min-w-0 leading-none", compact && "sr-only")}>
        <span className="block truncate text-[length:var(--fs-13)] font-semibold tracking-[-0.015em] text-foreground">Prumo</span>
        <span className="mt-1 block text-[length:var(--fs-9)] font-semibold tracking-[0.12em] whitespace-nowrap text-primary/80 uppercase">
          My life in control
        </span>
      </span>
    </span>
  );
}

type NavLinkProps = {
  href: string;
  label: string;
  Icon: Icon;
  level: "area" | "page";
  state: "current" | "open" | "idle";
  compact: boolean;
  testId: string;
  /** A tela aberta é a deste link (`aria-current`). */
  current?: boolean;
  /** Onde o item leva além da tela em si, como o ativo de Posições; vai na descrição, não no nome do link. */
  hint?: string;
  onNavigate?: () => void;
};

function NavLink({ href, label, Icon, level, state, compact, testId, current, hint, onNavigate }: NavLinkProps) {
  const hintId = useId();

  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      aria-describedby={hint && !compact ? hintId : undefined}
      title={compact ? (hint ? `${label}: ${hint}` : label) : undefined}
      data-testid={testId}
      onClick={(event) => {
        if (!confirmDiscardChanges()) {
          event.preventDefault();
          return;
        }
        onNavigate?.();
      }}
      className={navRow({ level, state, compact })}
    >
      {state === "current" ? <span aria-hidden="true" className={navRowMark({ placement: level === "page" && !compact ? "guide" : "edge" })} /> : null}
      <Icon aria-hidden="true" size={level === "area" ? 18 : 16} weight="duotone" className={navRowIcon({ state })} />
      <span className={cn("min-w-0 flex-1 truncate", compact && "sr-only")}>{label}</span>
      {hint && !compact ? (
        <span
          id={hintId}
          aria-hidden="true"
          data-testid="page-memory"
          className="max-w-[45%] shrink-0 truncate text-[length:var(--fs-11)] font-normal text-muted-foreground/80"
        >
          {hint}
        </span>
      ) : null}
    </Link>
  );
}

/** A linha de uma área com várias telas: só abre e fecha, sem sair da tela atual (spec 129). */
function AreaToggle({
  area,
  open,
  containsPage,
  compact,
  controls,
  onToggle,
}: {
  area: AppArea;
  open: boolean;
  containsPage: boolean;
  compact: boolean;
  controls: string;
  onToggle: () => void;
}) {
  const AreaIcon = AREA_ICONS[area.key];
  const CaretIcon = open ? CaretDownIcon : CaretRightIcon;
  const state = containsPage ? "open" : "idle";

  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      title={compact ? area.label : undefined}
      data-testid={`area-link-${area.key}`}
      onClick={onToggle}
      className={cn(navRow({ level: "area", state, compact }), "w-full cursor-pointer text-left")}
    >
      <AreaIcon aria-hidden="true" size={18} weight="duotone" className={navRowIcon({ state })} />
      <span className={cn("min-w-0 flex-1 truncate", compact && "sr-only")}>{area.label}</span>
      {!compact ? <CaretIcon aria-hidden="true" size={12} weight="bold" className="shrink-0 text-muted-foreground" /> : null}
    </button>
  );
}

/**
 * A árvore de áreas, com as telas indentadas sobre um fio fino. Abre sozinha a
 * área da tela atual; o que o usuário abre ou fecha fica lembrado. Recolhida, a
 * barra mostra o ícone da área e, se aberta, os ícones das telas.
 */
function AreaTree({
  areas,
  page,
  positionReturn,
  areaChoices,
  compact = false,
  onNavigate,
}: {
  areas: readonly AppArea[];
  page: PageKey;
  positionReturn?: PositionReturn | null;
  areaChoices: string;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const { hrefOf, back } = useNavHref(page, positionReturn);
  const currentArea = areaOfPage(areas, page);
  const { choices, setOpen } = useAreaChoices(areaChoices);
  const idPrefix = useId();

  return (
    <div className="space-y-6">
      {groupsOf(areas).map(([group, items]) => (
        <div key={group}>
          <p
            className={cn(
              "mb-2 px-3 text-[length:var(--fs-10)] font-semibold tracking-[0.16em] text-muted-foreground/80 uppercase",
              compact && "sr-only",
            )}
          >
            {group}
          </p>
          <ul className="space-y-1">
            {items.map((area) => {
              if (area.pages.length === 1) {
                const [entry] = area.pages;
                // Sozinha, a tela aparece com o próprio nome: quem só tem Gastos familiares não vê "Renda".
                const current = page === entry.key;

                return (
                  <li key={area.key}>
                    <NavLink
                      href={hrefOf(entry)}
                      label={entry.label}
                      Icon={PAGE_ICONS[entry.key]}
                      level="area"
                      state={current ? "current" : "idle"}
                      compact={compact}
                      testId={`area-link-${entry.key}`}
                      current={current}
                      onNavigate={onNavigate}
                    />
                  </li>
                );
              }

              const containsPage = currentArea?.key === area.key;
              const open = choices.get(area.key) ?? containsPage;
              const listId = `${idPrefix}-${area.key}`;

              return (
                <li key={area.key}>
                  <AreaToggle
                    area={area}
                    open={open}
                    containsPage={containsPage}
                    compact={compact}
                    controls={listId}
                    onToggle={() => setOpen(area.key, !open)}
                  />
                  {open ? (
                    <ul
                      id={listId}
                      data-testid={`area-pages-${area.key}`}
                      className={cn("mt-1 space-y-0.5", !compact && "ml-[21px] border-l border-sidebar-border pl-2")}
                    >
                      {area.pages.map((item) => {
                        const current = page === item.key;

                        return (
                          <li key={item.key}>
                            <NavLink
                              href={hrefOf(item)}
                              label={item.label}
                              Icon={PAGE_ICONS[item.key]}
                              level="page"
                              state={current ? "current" : "idle"}
                              compact={compact}
                              testId={`page-link-${item.key}`}
                              current={current}
                              hint={item.key === "positions" ? back?.label : undefined}
                              onNavigate={onNavigate}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function useSignOut() {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  const signOut = async () => {
    setLeaving(true);
    const result = await authClient.signOut();

    if (result.error) {
      setLeaving(false);
      showAppToast({ tone: "error", title: "Não foi possível sair agora. Tente de novo." });
      return;
    }

    router.replace("/entrar");
    router.refresh();
  };

  return { leaving, signOut };
}

const footerButton =
  "grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-white/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50 pointer-coarse:size-11";

/** O rodapé: a conta, com a engrenagem da Configuração e o Sair ao lado. */
function AccountFooter({ user, page, compact = false, onNavigate }: { user: AreaNavProps["user"]; page: PageKey; compact?: boolean; onNavigate?: () => void }) {
  const { leaving, signOut } = useSignOut();
  const { hrefOf } = useNavHref(page);
  const current = page === SETTINGS_PAGE.key;

  return (
    <div className={cn("flex items-center gap-2.5 rounded-xl border border-sidebar-border bg-white/[0.02] p-2", compact && "flex-col p-1.5")}>
      <UserCircleIcon aria-hidden="true" size={26} weight="duotone" className="shrink-0 text-primary" />
      <div className={cn("min-w-0 flex-1", compact && "sr-only")}>
        <p className="truncate text-xs font-medium text-foreground">{user.name}</p>
        <p className="truncate text-[length:var(--fs-10)] text-muted-foreground">{user.email}</p>
      </div>
      <div className={cn("flex shrink-0 items-center gap-0.5", compact && "flex-col")}>
        <Link
          href={hrefOf(SETTINGS_PAGE)}
          aria-label={SETTINGS_PAGE.label}
          aria-current={current ? "page" : undefined}
          title={SETTINGS_PAGE.label}
          data-testid="area-link-settings"
          onClick={(event) => {
            if (!confirmDiscardChanges()) {
              event.preventDefault();
              return;
            }
            onNavigate?.();
          }}
          className={cn(footerButton, current && "bg-sidebar-accent text-primary hover:text-primary")}
        >
          <GearSixIcon aria-hidden="true" size={17} weight="duotone" />
        </Link>
        <button type="button" onClick={signOut} disabled={leaving} aria-label="Sair" title="Sair" className={footerButton}>
          {leaving ? <CircleNotchIcon aria-hidden="true" size={15} className="animate-spin" /> : <SignOutIcon aria-hidden="true" size={15} />}
        </button>
      </div>
    </div>
  );
}

// A barra é montada de novo em cada tela: a rolagem dela fica guardada aqui, para o menu não voltar ao topo ao navegar.
let sidebarScroll: number | null = null;

function restoreSidebarScroll(nav: HTMLElement | null) {
  if (!nav) return;

  if (sidebarScroll !== null) {
    nav.scrollTop = sidebarScroll;
    return;
  }

  // Na primeira abertura, traz a tela atual para dentro da parte visível.
  const current = nav.querySelector("a[aria-current='page']")?.getBoundingClientRect();
  const hidden = current ? current.bottom - nav.getBoundingClientRect().bottom : 0;
  if (hidden > 0) nav.scrollTop = hidden + 12;
}

/**
 * Barra lateral do computador. Recolhida, fica só com os ícones; a escolha
 * fica num cookie, para a página já vir do servidor na largura certa.
 */
export function AreaSidebar({
  areas,
  page,
  user,
  positionReturn,
  areaChoices,
  collapsed: initiallyCollapsed,
}: AreaNavProps & { collapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);

  const width = cn("transition-[width] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]", collapsed ? "w-[72px]" : "w-[248px]");

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <>
      {/* Guarda o lugar da barra, que é fixa na janela e rola separada da página. */}
      <div aria-hidden="true" className={cn("hidden shrink-0 lg:block", width)} />
      <aside
        data-testid="area-sidebar"
        data-collapsed={collapsed || undefined}
        className={cn(
          "fixed inset-y-0 left-0 z-10 hidden flex-col border-r border-sidebar-border bg-sidebar pt-[env(safe-area-inset-top,0px)] lg:flex",
          width,
        )}
      >
        {/* O recolher fica no topo, só o ícone, no lugar do X da gaveta do celular. */}
        <div
          className={cn(
            "flex shrink-0 items-center",
            collapsed ? "flex-col gap-2 pt-3.5 pb-1.5" : "h-16 justify-between gap-2 pr-3 pl-4",
          )}
        >
          <Link
            href="/"
            aria-label={collapsed ? "Prumo" : undefined}
            className="min-w-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <Brand compact={collapsed} />
          </Link>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expandir o menu" : "Recolher o menu"}
            title={collapsed ? "Expandir o menu" : "Recolher o menu"}
            data-testid="area-sidebar-toggle"
            className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-white/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <SidebarSimpleIcon aria-hidden="true" size={17} weight="bold" />
          </button>
        </div>

        <nav
          ref={restoreSidebarScroll}
          onScroll={(event) => {
            sidebarScroll = event.currentTarget.scrollTop;
          }}
          aria-label="Áreas"
          className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-4 pb-3", collapsed && "px-2.5 pt-2")}
        >
          <AreaTree areas={areas} page={page} positionReturn={positionReturn} areaChoices={areaChoices} compact={collapsed} />
        </nav>

        <div className={cn("shrink-0 p-3", collapsed && "px-2.5")}>
          <AccountFooter user={user} page={page} compact={collapsed} />
        </div>
      </aside>
    </>
  );
}

/**
 * Menu hambúrguer do celular e dos tablets: abre uma gaveta pela esquerda,
 * com o foco preso nela, fecha no Esc, no fundo, no X, ao arrastar para a
 * esquerda e ao escolher uma tela, e devolve o foco ao botão.
 */
export function AreaMenuButton({ areas, page, user, positionReturn, areaChoices, className }: AreaNavProps & { className?: string }) {
  const [open, setOpen] = useState(false);

  return (
    <Drawer.Root open={open} onOpenChange={setOpen} swipeDirection="left">
      <Drawer.Trigger
        aria-label="Abrir o menu das áreas"
        data-testid="area-menu-button"
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-card/70 text-foreground outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-ring/50",
          className,
        )}
      >
        <ListIcon aria-hidden="true" size={18} weight="bold" />
      </Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-50 min-h-dvh bg-black/60 opacity-[calc(1-var(--drawer-swipe-progress))] transition-opacity duration-[350ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:duration-0 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Drawer.Viewport className="fixed inset-0 z-50 flex justify-start">
          <Drawer.Popup
            data-testid="area-menu"
            className="flex h-full w-[min(300px,calc(100vw-3.5rem))] flex-col border-r border-sidebar-border bg-sidebar pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] text-foreground shadow-2xl outline-none [transform:translateX(var(--drawer-swipe-movement-x))] transition-transform duration-[350ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-swiping:select-none data-ending-style:[transform:translateX(-100%)] data-starting-style:[transform:translateX(-100%)]"
          >
            <div className="flex h-16 shrink-0 items-center justify-between gap-3 px-4">
              <Drawer.Title className="min-w-0">
                <Brand />
              </Drawer.Title>
              <Drawer.Close
                aria-label="Fechar o menu"
                className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <XIcon aria-hidden="true" size={16} weight="bold" />
              </Drawer.Close>
            </div>
            <Drawer.Content className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-4">
              <nav aria-label="Áreas">
                <AreaTree
                  areas={areas}
                  page={page}
                  positionReturn={positionReturn}
                  areaChoices={areaChoices}
                  onNavigate={() => setOpen(false)}
                />
              </nav>
            </Drawer.Content>
            <div className="shrink-0 p-3">
              <AccountFooter user={user} page={page} onNavigate={() => setOpen(false)} />
            </div>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
