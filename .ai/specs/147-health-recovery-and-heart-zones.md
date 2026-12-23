# 147 — Saúde: Recuperação, zonas cardíacas e passos

Estado: **implementada**; tela e publicação aprovadas pelo usuário em 2026-12-23, com o PR da tarefa (plano aprovado em 2026-12-22). Grande e sensível: modelo de dados, dados de saúde, escopo por usuário.

Origem: depois de ver tudo o que o MCP da Garmin entrega, o usuário pediu um lugar só, em Saúde, para sono e recuperação, de forma sucinta, e em
Treinos o tempo em cada zona cardíaca e os passos. O que não entrar no app ele pergunta ao MCP da Garmin.

## Decisões

- **Área Recuperação** (`AppModule.RECOVERY`, `/recuperacao`, uma tela só), no grupo Saúde, desligada em conta nova.
- **Quatro cards**: sono, HRV, frequência em repouso e Body Battery ao acordar. Seguem o período de cima (pedido do usuário no teste, 2026-12-22; antes
  mostravam sempre o último dia): a média dele, a diferença para o período anterior de mesmo tamanho e o último valor. Sem dado para o período anterior
  inteiro, a diferença não aparece. A HRV diz se a **média de 7 dias** está na faixa normal, a mesma comparação que a Garmin faz: uma noite isolada fora
  da faixa não quer dizer nada.
- **Um gráfico** com a métrica à escolha (as quatro e o estresse): o valor de cada dia e a média de 7 dias; na HRV, a faixa normal ao fundo.
- **Tabela por dia**, no padrão de Posições, com estresse e frequência mínima e máxima. Quem usa escolhe as colunas no botão "Colunas" (`ColumnPicker`,
  guardado no navegador, ao menos uma). Embaixo de cada número, um traço situa o dia entre o menor e o maior valor do período; os meses separam os dias,
  com as próprias médias; o rodapé traz a média e os extremos embaixo de cada coluna, e a coluna da métrica do gráfico fica tingida.
- **Período** no `PeriodFilter`: vale para os cards, o gráfico e a tabela.
- **Treinos**: tempo em cada zona cardíaca (no período e por treino) e passos por dia. Os limites das zonas ficam só na legenda.
- **Fora**: séries e repetições, oxigenação, respiração, idade fitness, hidratação e fases do sono.

## Modelo

- `recovery_days`: um por data, tudo opcional (sono em segundos, nota, HRV e a faixa, frequências, estresse, Body Battery ao acordar).
- `training_activities` ganha `zone1_seconds` a `zone5_seconds`, opcionais; `training_heart_zones` guarda o início de cada zona (uma linha por usuário).

## Regras

- Estresse e frequência mínima e máxima de um dia só valem com o dia acabado; sono, HRV, repouso e Body Battery ao acordar valem no próprio dia.
- O Body Battery ao acordar só vem na consulta de um dia (`garmin_get_daily_summary`), não na de intervalo: a sincronização faz uma chamada por dia.
- Um valor que a Garmin deixa de mandar não apaga o que já estava gravado.
- As duas áreas usam o mesmo `pnpm garmin:sync` e o mesmo agendamento; cada uma só sincroniza se estiver ligada, e a falha de uma não impede a outra.
- Sem orientação clínica: a tela mostra números, não diagnóstico.

## Critérios de aceite

1. Com a área desligada, tela, rota de backup e MCP recusam; os dados ficam.
2. Sincronizar duas vezes não duplica nem cruza usuários.
3. O backup das duas áreas vai e volta; o arquivo de Treinos da versão 1 continua entrando.
4. Tela em 1440 px e no celular sem rolagem lateral nem erro no console.
5. `resumo_recuperacao` no MCP do Prumo, com as mesmas médias dos cards, e zonas em `resumo_treinos`.
6. Trocar o período muda os cards, o gráfico e a tabela; a escolha das colunas continua depois de recarregar.

## Verificação

`pnpm check`, unitários, integração no schema `teste`, sincronização real no `teste`, telas nas duas larguras. O `public` só
recebe a migração depois do merge.
