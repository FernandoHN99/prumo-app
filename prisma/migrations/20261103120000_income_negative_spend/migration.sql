-- Saídas do mês podem ser negativas (spec 099): um estorno ou o reembolso que
-- chega depois do gasto. O CHECK da spec 088 recusava qualquer valor negativo;
-- passa a valer só para as entradas (salário líquido e VA/VR recebido).
ALTER TABLE "income_months" DROP CONSTRAINT "income_months_values_not_negative";
ALTER TABLE "income_months" ADD CONSTRAINT "income_months_inputs_not_negative" CHECK (
    COALESCE("net_income", 0) >= 0 AND COALESCE("meal_voucher", 0) >= 0
);
