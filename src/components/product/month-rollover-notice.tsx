"use client";

import { Dialog } from "@base-ui/react/dialog";
import { CalendarCheckIcon } from "@phosphor-icons/react/dist/ssr";

import { acknowledgeRolloverNotice } from "@/components/product/quote-refresh-client";
import type { RolloverNotice } from "@/modules/portfolio/domain/month-rollover";
import { formatMonth, formatMonthCompact } from "@/modules/portfolio/presentation/portfolio-format";
import { parseMonthParam } from "@/modules/portfolio/presentation/reference-month";
import { backdropClass, centeredPopupClass, primaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

const listFormat = new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" });

function compact(month: string) {
  const date = parseMonthParam(month);
  return date ? formatMonthCompact(date) : month;
}

function day(value: string) {
  const [year, month, date] = value.split("-");
  return `${date}/${month}/${year}`;
}

/**
 * Aviso da virada automática (D4 da spec 141): o mês novo foi criado sozinho, e o anterior, fechado com os valores do
 * último dia. Aparece em qualquer tela de Investimentos até o usuário dar OK; fechar o aviso também conta como OK.
 */
export function MonthRolloverNotice({ notice, saving }: { notice: RolloverNotice | null; saving: boolean }) {
  const months = notice?.months ?? [];
  const first = months[0] ? parseMonthParam(months[0]) : null;
  const single = months.length === 1;

  return (
    <Dialog.Root
      open={notice !== null}
      onOpenChange={(open) => {
        if (!open && !saving) {
          void acknowledgeRolloverNotice();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={centeredPopupClass} data-testid="month-rollover-notice">
          {notice ? (
            <>
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <CalendarCheckIcon aria-hidden="true" size={18} weight="duotone" />
                </span>
                <div className="min-w-0">
                  <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">
                    {single && first
                      ? `Competência de ${formatMonth(first).toLocaleLowerCase("pt-BR")} criada`
                      : `${months.length} competências criadas`}
                  </Dialog.Title>
                  <Dialog.Description render={<div />} className="mt-2 space-y-2 text-sm leading-6 text-muted-foreground">
                    <p>
                      {single
                        ? `As posições e os rateios passaram para ${compact(months[0])}.`
                        : `${listFormat.format(months.map(compact))}, cada uma a partir da anterior.`}
                    </p>
                    {notice.closedMonth && notice.closingDay ? (
                      <p>
                        {`${compact(notice.closedMonth)} foi fechada com os valores de ${day(notice.closingDay)}: a última cotação de cada ativo até esse dia e o rendimento automático até o fim do mês. Para corrigir algo, reabra o mês na linha do tempo.`}
                      </p>
                    ) : null}
                  </Dialog.Description>
                </div>
              </div>
              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void acknowledgeRolloverNotice()}
                  className={primaryButtonClass}
                >
                  OK
                </button>
              </div>
            </>
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
