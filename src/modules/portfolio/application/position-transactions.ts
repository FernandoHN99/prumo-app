import { editingDependencies, unwrap } from "@/modules/portfolio/application/editing-session";
import {
  makeAddMovement,
  makeLiquidatePosition,
  makeRemoveMovement,
  makeUpdateMovement,
} from "@/modules/portfolio/composition/month-editing";
import type { LiquidationInput, TransactionInput } from "@/modules/portfolio/domain/movement-rules";

// Movimentações das posições (specs 056, 057, 076 e 113). Desde a F4b da spec 142 a regra está nos casos de uso de
// `application/use-cases/movements/`; aqui ficam as entradas da tela e do MCP, com o desfazer da competência.

export type { LiquidationInput, TransactionInput } from "@/modules/portfolio/domain/movement-rules";

export async function addTransaction(input: { monthId: string; transaction: TransactionInput }) {
  return unwrap(await makeAddMovement(await editingDependencies()).execute(input));
}

/** Corrige uma movimentação do mês aberto (spec 057). */
export async function updateTransaction(input: { monthId: string; transactionId: string; transaction: TransactionInput }) {
  return unwrap(await makeUpdateMovement(await editingDependencies()).execute(input));
}

/** Apaga uma movimentação do mês aberto e recalcula a posição. */
export async function removeTransaction(input: { monthId: string; transactionId: string }) {
  return unwrap(await makeRemoveMovement(await editingDependencies()).execute(input));
}

/** Liquida uma posição (spec 076): uma retirada total, com desfazer. */
export async function liquidatePosition(input: { monthId: string; liquidation: LiquidationInput }) {
  return unwrap(await makeLiquidatePosition(await editingDependencies()).execute(input));
}
