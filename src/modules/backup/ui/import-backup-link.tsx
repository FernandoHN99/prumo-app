import { ArchiveIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

import { headerButton } from "@/components/product/page-controls";

/**
 * Convite do estado vazio de Gastos familiares e Recebimentos (spec 112): o
 * backup deixou as telas e vive na Configuração.
 */
export function ImportBackupLink() {
  return (
    <Link href="/configuracao#backup" className={headerButton({ variant: "secondary" })}>
      <ArchiveIcon aria-hidden="true" className="text-primary" size={16} weight="duotone" />
      Importar backup
    </Link>
  );
}
