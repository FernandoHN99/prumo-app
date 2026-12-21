-- Áreas opcionais (spec 121): Investimentos e CLT × PJ, que eram áreas-base sem linha em `module_grants`,
-- viram áreas que o usuário liga na Configuração. Um valor de enum só pode ser usado depois do commit da
-- migração que o cria, então a carga das linhas vai na migração seguinte.
ALTER TYPE "AppModule" ADD VALUE 'INVESTMENTS';
ALTER TYPE "AppModule" ADD VALUE 'CLT_PJ';
