-- Regras da carteira no banco (spec 117). Os dados de produção, conferidos em 2026-11-18 pelo MCP
-- (somente leitura), já cumprem todas elas: quantidades e valores não negativos, aporte, retirada e
-- saldo inicial positivos (o rendimento de acerto pode ser negativo, como na spec 059), pesos e metas
-- entre 0 e 1, tolerância entre 0 e 20 e competências no dia 1. A soma dos pesos e das metas continua
-- na aplicação.

ALTER TABLE "positions" ADD CONSTRAINT "positions_amounts_not_negative" CHECK (
  "quantity" >= 0 AND "opening_quantity" >= 0 AND "total_brl" >= 0
);

ALTER TABLE "position_transactions" ADD CONSTRAINT "position_transactions_quantity_not_negative" CHECK (
  "quantity" >= 0
);

ALTER TABLE "position_transactions" ADD CONSTRAINT "position_transactions_amount_sign" CHECK (
  "kind" = 'INCOME' OR "amount_brl" > 0
);

ALTER TABLE "position_transactions" ADD CONSTRAINT "position_transactions_usd_positive" CHECK (
  ("amount_usd" IS NULL OR "amount_usd" > 0) AND ("exchange_rate_brl" IS NULL OR "exchange_rate_brl" > 0)
);

ALTER TABLE "portfolio_months" ADD CONSTRAINT "portfolio_months_first_day" CHECK (
  EXTRACT(DAY FROM "reference_date") = 1
);

ALTER TABLE "position_allocations" ADD CONSTRAINT "position_allocations_weight_range" CHECK (
  "weight" BETWEEN 0 AND 1
);

ALTER TABLE "position_allocations" ADD CONSTRAINT "position_allocations_rate_not_negative" CHECK (
  "rate_percent" IS NULL OR "rate_percent" >= 0
);

ALTER TABLE "allocation_targets" ADD CONSTRAINT "allocation_targets_percentage_range" CHECK (
  "percentage" BETWEEN 0 AND 1
);

ALTER TABLE "target_plans" ADD CONSTRAINT "target_plans_tolerance_range" CHECK (
  "tolerance_percent" BETWEEN 0 AND 20
);
