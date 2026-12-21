-- Áreas opcionais (spec 121): quem já existe continua com Investimentos e CLT × PJ, que antes todo usuário
-- tinha. As concessões de Gastos familiares, Recebimentos, Previdência e Saúde que já existem não mudam.
INSERT INTO "module_grants" ("id", "user_id", "module", "granted_at")
SELECT gen_random_uuid(), u."id", base."module"::"AppModule", now()
FROM "users" u
CROSS JOIN (VALUES ('INVESTMENTS'), ('CLT_PJ')) AS base("module")
ON CONFLICT ("user_id", "module") DO NOTHING;
