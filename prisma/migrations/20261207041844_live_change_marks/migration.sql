-- Marca de mudança por usuário (spec 122): a tela aberta consulta `version` e se atualiza quando ela sobe.
CREATE TABLE "user_change_marks" (
    "user_id" UUID NOT NULL,
    "version" BIGINT NOT NULL DEFAULT 1,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_change_marks_pkey" PRIMARY KEY ("user_id")
);

-- Sobe a marca do dono da linha que mudou. Sem chave estrangeira na marca: o gatilho também dispara no
-- cascateamento da exclusão do usuário, quando a linha dele em `users` já não existe.
CREATE FUNCTION "touch_user_change"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  owner uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    owner := OLD."user_id";
  ELSE
    owner := NEW."user_id";
  END IF;

  INSERT INTO "user_change_marks" ("user_id", "version", "changed_at")
  VALUES (owner, 1, clock_timestamp())
  ON CONFLICT ("user_id") DO UPDATE
    SET "version" = "user_change_marks"."version" + 1, "changed_at" = clock_timestamp();

  RETURN NULL;
END;
$$;

-- Um gatilho por linha em toda tabela de dados com `user_id`. Ficam de fora o que não é dado do usuário:
-- sessões, senhas, conexões do MCP, papéis, o desfazer operacional (dez minutos) e o registro das
-- leituras de documentos. Tabela nova com `user_id` precisa do gatilho (o teste de cobertura avisa).
DO $$
DECLARE
  tbl text;
BEGIN
  FOR tbl IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema = current_schema()
      AND c.column_name = 'user_id'
      AND c.table_name NOT IN (
        'sessions', 'auth_accounts', 'mcp_connections', 'mcp_authorization_codes', 'role_grants',
        'portfolio_undo_entries', 'document_extractions', 'user_change_marks'
      )
  LOOP
    EXECUTE format(
      'CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION "touch_user_change"()',
      tbl
    );
  END LOOP;
END;
$$;
