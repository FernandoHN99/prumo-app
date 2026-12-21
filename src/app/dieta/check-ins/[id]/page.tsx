import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/product/badge";
import { headerButton } from "@/components/product/page-controls";
import { requireModulePage } from "@/modules/access/application/module-access";
import { getDietPeriod } from "@/modules/diet/application/get-diet-view";
import { formatDateShort } from "@/modules/diet/domain/dates";
import { CheckInView } from "@/modules/diet/ui/checkin-view";
import { DeleteCheckInButton } from "@/modules/diet/ui/diet-dialogs";
import { EditCheckInButton } from "@/modules/diet/ui/diet-manage";
import { checkInName, PHASE_KIND_LABELS } from "@/modules/diet/ui/diet-format";
import { DietPage } from "@/modules/diet/ui/diet-page";
import { DietShell } from "@/modules/diet/ui/diet-shell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Check-in",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Um check-in (spec 137): só do dono e com a concessão `DIET`; outro check-in ou endereço inválido dá 404.
export default async function DietCheckInPage({ params }: { params: Promise<{ id: string }> }) {
  await requireModulePage("DIET");
  const { id } = await params;
  const detail = UUID.test(id) ? await getDietPeriod(id.toLowerCase()) : null;

  if (!detail) {
    notFound();
  }

  const { period } = detail;
  const subtitle = (
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-mono">{formatDateShort(period.startDate)}{period.current ? "" : ` a ${formatDateShort(period.lastDate)} · ${period.days} dias`}</span>
      {period.current ? <Badge tone="primary">em andamento</Badge> : null}
      {period.phase ? <span><span className="max-sm:hidden">· </span>{PHASE_KIND_LABELS[period.phase.kind]}</span> : null}
    </span>
  );
  const actions = (
    <>
      {detail.previousId ? (
        <Link href={`/dieta/check-ins/${detail.previousId}`} className={headerButton({ variant: "secondary" })} aria-label="Check-in anterior">
          <CaretLeftIcon aria-hidden="true" size={14} weight="bold" />
        </Link>
      ) : null}
      {detail.nextId ? (
        <Link href={`/dieta/check-ins/${detail.nextId}`} className={headerButton({ variant: "secondary" })} aria-label="Próximo check-in">
          <CaretRightIcon aria-hidden="true" size={14} weight="bold" />
        </Link>
      ) : null}
      <EditCheckInButton checkIn={period.checkIn} today={detail.today} label={checkInName(period.number, period.startDate)} />
      <DeleteCheckInButton id={period.id} label={checkInName(period.number, period.startDate)} />
    </>
  );

  return (
    <DietShell page="diet-checkins">
      {(menu) => (
        <DietPage title={`Check-in #${period.number}`} menu={menu} testId="diet-checkin" subtitle={subtitle} actions={actions}>
          <CheckInView detail={detail} />
        </DietPage>
      )}
    </DietShell>
  );
}
