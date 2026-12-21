-- A função da marca de mudança (spec 122) acha `user_change_marks` pelo `search_path` de quem grava: uma conexão sem o
-- schema do app (um console manual) falharia em toda gravação das tabelas com gatilho. Fixa o schema onde a função foi criada.
DO $$
BEGIN
  EXECUTE format('ALTER FUNCTION "touch_user_change"() SET search_path = %I', current_schema());
END;
$$;
