# Saúde (Recuperação)

Sono, HRV, frequência em repouso, Body Battery e estresse vindos da Garmin ([spec 147](../../../.ai/specs/147-health-recovery-and-heart-zones.md)), no
[padrão de camadas](../../../docs/architecture.md#padrão-de-camadas-spec-142-desde-2026-12-16). Dado de saúde: sem orientação clínica nem alarme.

- Leitura e gravação passam por `getRecoveryContext`, que confere `RECOVERY`; a exceção é o `scripts/garmin-sync.ts`, que confere a concessão e usa
  `scopedPrisma`. Datas, períodos e a janela da sincronização vêm de `modules/training/domain`.
- O sono e a HRV são da noite que terminou na data. Estresse e frequência mínima e máxima só valem com o dia acabado (`settleDay`).
- O período da tela vale para cards, gráfico e tabela (`periodSummary`, `spreadOf`); o MCP usa as mesmas funções.
- A HRV é comparada com a faixa normal pela média de 7 dias, nunca por uma noite.
- O Body Battery ao acordar só existe na consulta de um dia: uma chamada por dia. A Garmin aceita 100 por minuto, e o `patientCaller` espera quando passa.
- Um valor nulo na fonte não apaga o já gravado. O log leva só contagens.
- Testes que gravam: `tests/integration/recovery.test.ts`, no schema `teste`.
