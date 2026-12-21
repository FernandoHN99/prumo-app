-- Spec 107: o salário líquido passa a ser de cada holerite, e o VA/VR recebido vira uma
-- entrada do mês. Nada é apagado: as colunas `income_months.net_income` e `meal_voucher`
-- ficam sem uso, como cópia do que havia antes da conversão (uma spec futura as remove).
--
-- Regra da conversão (a mesma do backup das versões 1 a 6, domain/income-legacy.ts):
--   * o líquido do mês (nulo vale 0) vai para UM holerite do mês: o de tipo Salário, o de maior
--     bruto, o mais antigo; os outros ficam com líquido 0, e o total do mês não muda;
--   * mês sem holerite e com líquido maior que zero: nasce uma entrada "Outro" com esse valor;
--   * VA/VR recebido maior que zero vira uma entrada do tipo MEAL_VOUCHER.
-- Ao final, um bloco confere que o total de entradas de cada mês é o mesmo de antes; se
-- não for, a migração inteira é desfeita.

ALTER TABLE "income_payslips" ADD COLUMN "net_salary" DECIMAL(12,2);

WITH ranked AS (
    SELECT
        "id",
        "income_month_id",
        ROW_NUMBER() OVER (
            PARTITION BY "income_month_id"
            ORDER BY ("kind" = 'SALARY') DESC, "gross_salary" DESC, "created_at" ASC, "id" ASC
        ) AS "position"
    FROM "income_payslips"
)
UPDATE "income_payslips" AS p
SET "net_salary" = CASE WHEN r."position" = 1 THEN COALESCE(m."net_income", 0) ELSE 0 END
FROM ranked AS r
JOIN "income_months" AS m ON m."id" = r."income_month_id"
WHERE p."id" = r."id";

ALTER TABLE "income_payslips" ALTER COLUMN "net_salary" SET NOT NULL;

-- Regra que o Prisma não declara: o líquido do holerite nunca é negativo (a entrada tem sempre
-- valor positivo e a saída negativa continua sendo do Cartão, PIX e VA/VR gasto, specs 099 e 100).
ALTER TABLE "income_payslips" ADD CONSTRAINT "income_payslips_net_salary_non_negative" CHECK ("net_salary" >= 0);

-- As entradas novas e a conferência ficam num bloco só, que não depende de como o cliente
-- agrupa as instruções do arquivo: se o total de algum mês mudar, o bloco falha.
DO $$
DECLARE
    created uuid[] := '{}';
    batch uuid[];
    mismatched integer;
BEGIN
    WITH inserted AS (
        INSERT INTO "income_entries" ("id", "user_id", "income_month_id", "kind", "label", "amount", "created_at", "updated_at")
        SELECT gen_random_uuid(), m."user_id", m."id", 'OTHER', 'Líquido do mês (sem holerite)', m."net_income", m."created_at", CURRENT_TIMESTAMP
        FROM "income_months" AS m
        WHERE m."net_income" > 0
          AND NOT EXISTS (SELECT 1 FROM "income_payslips" AS p WHERE p."income_month_id" = m."id")
        RETURNING "id"
    )
    SELECT COALESCE(array_agg("id"), '{}') INTO batch FROM inserted;
    created := created || batch;

    WITH inserted AS (
        INSERT INTO "income_entries" ("id", "user_id", "income_month_id", "kind", "label", "amount", "created_at", "updated_at")
        SELECT gen_random_uuid(), m."user_id", m."id", 'MEAL_VOUCHER', NULL, m."meal_voucher", m."created_at" + INTERVAL '1 millisecond', CURRENT_TIMESTAMP
        FROM "income_months" AS m
        WHERE m."meal_voucher" > 0
        RETURNING "id"
    )
    SELECT COALESCE(array_agg("id"), '{}') INTO batch FROM inserted;
    created := created || batch;

    SELECT count(*) INTO mismatched
    FROM "income_months" AS m
    WHERE COALESCE(m."net_income", 0) + COALESCE(m."meal_voucher", 0)
        <> (SELECT COALESCE(SUM(p."net_salary"), 0) FROM "income_payslips" AS p WHERE p."income_month_id" = m."id")
         + (SELECT COALESCE(SUM(e."amount"), 0) FROM "income_entries" AS e WHERE e."income_month_id" = m."id" AND e."id" = ANY (created));

    IF mismatched > 0 THEN
        RAISE EXCEPTION 'Spec 107: % mes(es) com o total de entradas diferente depois da conversao do liquido e do VA/VR.', mismatched;
    END IF;
END
$$;
