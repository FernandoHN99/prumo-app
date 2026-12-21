-- Calculadora de dieta (spec 135): ferramenta opcional, com concessão própria em `module_grants`.
-- Contas novas nascem com ela ligada (`DEFAULT_MODULES`); as existentes ligam na Configuração, sem carga.
ALTER TYPE "AppModule" ADD VALUE 'DIET_CALCULATOR';
