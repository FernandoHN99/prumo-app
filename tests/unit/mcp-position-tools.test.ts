import assert from "node:assert/strict";
import { test } from "node:test";

import { stepForMcp } from "@/modules/mcp/application/position-tools";

const step = { fromMonth: "2026-10", acrossMissing: false, changePercent: null, pricePercent: null };
const parts = ["pela_cotacao", "aportes_e_retiradas", "rendimento_incorporado", "transferencias_internas", "saldo_inicial", "sem_explicacao"] as const;
const total = (row: ReturnType<typeof stepForMcp>) => parts.reduce((sum, key) => sum + Number(row[key] ?? 0), 0);

test("detalhe_posicao: as parcelas do mês somam a variação, com transferência e dividendo em dinheiro", () => {
  const transfer = stepForMcp({ ...step, changeBrl: -1000, priceEffectBrl: 0, flowBrl: 0, incomeBrl: 0, capitalizedIncomeBrl: 0, internalBrl: -1000, openingBrl: 0, unexplainedBrl: 0 });
  assert.equal(transfer.transferencias_internas, "-1000.00");
  assert.equal(total(transfer), Number(transfer.variacao));

  const dividend = stepForMcp({ ...step, changeBrl: 0, priceEffectBrl: 0, flowBrl: 0, incomeBrl: 50, capitalizedIncomeBrl: 0, internalBrl: 0, openingBrl: 0, unexplainedBrl: 0 });
  assert.deepEqual([dividend.rendimento_recebido, dividend.rendimento_incorporado], ["50.00", "0.00"]);
  assert.equal(total(dividend), Number(dividend.variacao));
});
