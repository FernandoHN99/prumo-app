# Saúde (Treinos)

Gasto de calorias e treinos vindos da Garmin ([spec 144](../../../.ai/specs/144-health-training-garmin.md)), no
[padrão de camadas](../../../docs/architecture.md#padrão-de-camadas-spec-142-desde-2026-12-16). Dado de saúde: sem orientação clínica.

- Leitura e gravação passam por `getTrainingContext` (`application/training-db.ts`), que confere `TRAINING`. A exceção é o
  `scripts/garmin-sync.ts`, sem sessão: ele confere a concessão e usa `scopedPrisma`.
- A origem dos dados é a porta `TrainingSource`; a Garmin é só um adaptador (`infrastructure/garmin/`). Outra origem é outro adaptador.
- Categoria e nome do tipo moram só em `domain/training.ts`; tipo desconhecido cai em "Outros".
- O gasto total do dia já inclui os treinos: nunca somar os dois. Médias só com dias completos e plausíveis; semana de segunda a domingo.
- Dia com repouso acima do dobro, ou abaixo da metade, da mediana é erro do relógio: `markImplausible` o tira das médias, sem apagar o registro.
- A caloria da Dieta é a **planejada**, não a ingerida: a diferença para o gasto é estimativa.
- As zonas cardíacas (spec 147) são nulas quando a fonte não informou, nunca cinco zeros; a soma só conta os treinos medidos.
- O log da sincronização leva só contagens; nenhum valor de saúde vai para log.
- O backup é `domain/training-backup-format.ts` e `application/training-backup.ts`; mudança de tabela segue
  [docs/backup-format.md](../../../docs/backup-format.md). Testes que gravam: `tests/integration/training.test.ts`, no schema `teste`.
