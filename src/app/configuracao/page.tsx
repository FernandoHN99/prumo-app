import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/product/app-shell";
import { isCompetence } from "@/lib/competence";
import { getSessionAccess } from "@/modules/access/application/module-access";
import { AreasSection } from "@/modules/access/ui/areas-section";
import { requireSessionUser } from "@/modules/auth/session";
import { AccountPanel } from "@/modules/auth/ui/account-panel";
import { listBackupFileTotals } from "@/modules/backup/application/backup-file-totals";
import { listBackupImports } from "@/modules/backup/application/backup-history";
import { selectableAreas } from "@/modules/backup/domain/full-backup-format";
import { BackupSection } from "@/modules/backup/ui/backup-section";
import { ConnectionsSection } from "@/modules/mcp/ui/connections-section";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Configuração",
};

// Configuração (specs 112, 116 e 121): só o que vale para a conta toda, as áreas ligadas, o backup dos
// dados com o histórico de importações, as Conexões com assistentes e a conta com o
// botão Sair. Os ajustes de cada tela ficam na própria tela, atrás do botão
// "Ajustes"; as metas da carteira, antes a seção Investimentos daqui, abrem na
// Visão geral (`/?ajustes=1`).
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string; secao?: string }>;
}) {
  const { mes, secao } = await searchParams;

  // Endereço antigo das metas: leva ao modal de Ajustes da Visão geral, na mesma competência.
  if (secao === "investimentos") {
    redirect(mes && isCompetence(mes) ? `/?mes=${mes}&ajustes=1` : "/?ajustes=1");
  }

  const user = await requireSessionUser();
  const [access, history] = await Promise.all([getSessionAccess(), listBackupImports()]);
  const fileTotals = await listBackupFileTotals(access?.access.modules ?? []);

  return (
    // Sem a faixa de competências: a Configuração não é de uma competência.
    <AppShell active="settings">
      <div
        data-testid="general-settings"
        className="relative mx-auto w-full max-w-[1472px] px-5 py-8 sm:px-7 sm:py-10 xl:px-12 xl:py-12"
      >
        <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />
        <header className="border-b border-border/70 pb-8">
          <h1 className="text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">Configuração</h1>
        </header>
        {/* As áreas que aparecem no menu (spec 121): o primeiro bloco, a porta de entrada de quem não ligou nenhuma. */}
        <div className="mt-6">
          <AreasSection modules={access?.access.modules ?? []} />
        </div>
        {/* Em tela larga, o backup fica à esquerda e as conexões e a conta à direita; abaixo de xl, uma coluna só. */}
        <div className="mt-6 grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
          {/* A chave faz o backup recomeçar com as áreas marcadas quando o usuário liga ou desliga uma área. */}
          <BackupSection
            key={selectableAreas(access?.access.modules ?? []).join(",")}
            areas={selectableAreas(access?.access.modules ?? [])}
            history={history}
            fileTotals={fileTotals}
          />
          <div className="space-y-6">
            <ConnectionsSection />
            <AccountPanel name={user.name} email={user.email} />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
