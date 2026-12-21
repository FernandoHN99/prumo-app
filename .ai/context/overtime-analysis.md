# Horas extras: análise das folhas mensais

A análise das folhas de horas mensais do dono (erros conhecidos dos arquivos, valores
por mês e conferência com os holerites) fica no registro privado, em
`.private/context/overtime-analysis.md` ([privacidade](../../docs/privacidade.md)).

As regras que saíram dela estão na [spec 098](../specs/098-overtime-control.md) e no
parser de `src/modules/income/`: a folha é o modelo "Monthly Status Report" (um arquivo por
mês, fechamento entre os dias 18 e 21), com anos arrastados e dias da semana trocados
corrigidos e relatados na importação.
