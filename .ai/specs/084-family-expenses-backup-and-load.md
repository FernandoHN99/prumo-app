# 084 — Backup de Gastos familiares e carga inicial

Estado: concluída e publicada em 2026-10-07. Carga feita no banco local e na
produção, na conta `voce@exemplo.com`, com a autorização do usuário.
Origem: pedido do usuário em 2026-10-07; fonte e limites no
[prompt de continuidade](../context/gastos-familia-prompt.md).

## Decisões

- **Arquivo próprio, separado do backup da carteira** (formato
  `meu-portfolio-gastos-familiares`, versão 1, tabelas `familyContacts`,
  `familySeries` e `familyEntries`; [formato](../../docs/backup-format.md)).
  - restaurar a carteira (versão 5, sem mudança) apaga e regrava só as tabelas
    de Investimentos: backups antigos não tocam nos gastos;
  - restaurar os gastos substitui só os gastos do usuário, numa transação com
    bloqueio próprio: a carteira e as concessões não mudam;
  - a conferência é estrita: tabela ou campo desconhecido (como `userId` ou
    `moduleGrants`), valor fora das regras, referência quebrada, pessoa
    repetida ou série mal numerada recusam o arquivo antes de gravar. Uma
    concessão nunca entra por backup.
- **Portas:** Configuração da área ("Backup" na página), `GET
  /api/gastos-familiares/backup` e `POST …/restore` (`check` e `apply`), e
  `pnpm family:backup export|restore --user <e-mail> [--apply]`. Todas pedem
  a concessão.
- **Idempotência da carga:** a restauração substitui os gastos do usuário,
  então repetir o mesmo arquivo dá o mesmo resultado, sem duplicar o lote.
  Os ids da conversão são estáveis (hash do arquivo e número da linha), e as
  linhas iguais da fonte continuam distintas.
- **Conversão controlada** (`pnpm family:convert <arquivo.txt>`,
  `src/modules/family-expenses/domain/source-sheet.ts`): lê as sete colunas
  separadas por tabulação, converte os meses em inglês por tabela fixa e o
  dinheiro brasileiro dígito a dígito, confere o saldo de cada linha contra o
  sinal do tipo e grava, ao lado da fonte (em `backups/gastos-familia/`, fora
  do Git), o backup e o relatório. A fonte não é alterada; linhas fora das
  regras ficam no relatório e fora do backup.

## Decisões do usuário sobre a fonte (2026-10-07)

- **Valores negativos:** trocar o tipo e usar o valor positivo, mantendo o
  saldo da planilha. Valem só para as duas linhas descritas
  (`NEGATIVE_VALUE_DECISIONS` em `scripts/family-expenses.ts`); outra linha
  negativa volta a pedir decisão.
  - linha 168: Jul/24 · Gasolina · Ana · DEVE −R$ 15,28 → DEVO R$ 15,28;
  - linha 296: Abr/25 · Gasolina Corolla · Clara · DEVO −R$ 31,50 → DEVE R$ 31,50.
- **Linhas iguais** (328 e 329; 396 e 397): mantidas como lançamentos
  distintos, como recomendado no prompt.
- Nenhuma parcela, recorrência ou correção foi criada a partir das descrições.

## Reconciliação (relatório da conversão)

- 494 lançamentos, 11 pessoas, 37 competências de Out/23 a Out/26; DEVE 338,
  DEVO 156; OK 477, NOK 17; nenhum problema pendente.
- Pendente em Set/26: Ana R$ 46,00, Bia R$ 73,90, Papai R$ 38,50,
  Clara R$ 33,00, Vovó R$ 134,85 — total R$ 301,37.
- Pendente em Out/26: Clara R$ 606,29, Bia R$ 96,00, Ana R$ 46,00 —
  total R$ 729,83.
- Totais: pendente +R$ 1.031,19, acertado +R$ 26.464,03, total +R$ 27.495,22,
  iguais à soma do Saldo da fonte (as decisões preservaram os saldos).

## Carga local (2026-10-07)

`pnpm family:backup restore --user voce@exemplo.com
backups/gastos-familia/gastos-familia-dados-corretos-2026-10-07.backup.json`:
a simulação mostrou 0 → 11 pessoas e 0 → 494 lançamentos; com `--apply`,
gravou 11 e 494, pendente +R$ 1.031,19. Contagens da carteira iguais antes e
depois (25 competências da conta, 837 posições e 739 movimentações no banco).

## Produção (2026-10-07)

Depois do deploy, que aplicou a migração e concedeu a área à conta do dono, a
carga foi feita pelo terminal com a conexão direta do Neon: simulação 0 → 11
pessoas e 0 → 494 lançamentos; aplicada, 11 e 494, pendente R$ 1.031,19
(Set/26 R$ 301,37; Out/26 R$ 729,83). A carteira ficou igual (838 posições, 743
movimentações, 66 competências). O arquivo convertido fica em
`backups/gastos-familia/`, fora do Git ([Produção](../context/production.md)).

## Verificação

- Integração: ida e volta exata do backup; o mesmo arquivo em outro usuário
  ganha ids novos sem mexer no primeiro; `userId` e `moduleGrants` no arquivo
  recusados; restaurar um backup da carteira sem a área mantém os gastos;
  carga do arquivo real duas vezes = 494 lançamentos, pendentes de Set/26 e
  Out/26 e total de +R$ 27.495,22.
- Unitário: a conversão do arquivo real reproduz os pendentes de Set/26 e
  Out/26 e os saldos de todas as linhas.
