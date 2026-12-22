# 144 — Saúde: Treinos (gasto de calorias e treinos vindos da Garmin)

Estado: **implementada no ambiente local em 2026-12-21**, com commit na `dev` local, sem push nem publicação. Grande e sensível: modelo de dados novo,
escopo por usuário, dados de saúde e uma gravação automática.

Origem: pedido do usuário em 2026-12-21: buscar uma vez por dia, no Mac, os dados do MCP da Garmin, ter uma área de treino
com visão geral (gráficos, calorias médias por semana, filtros) e a lista de todos os treinos (filtro por academia,
cardio), para cruzar o gasto com a dieta.

## Fatos observados (2026-12-21)

- O MCP `garmin` é um programa local por stdio (`uvx garmin-personal-mcp`), só leitura. Um script sem IA consegue chamá-lo
  neste Mac (testado com um resumo diário).
- Por dia a Garmin dá calorias de repouso, ativas e totais, e passos. Por atividade: tipo, início, duração, distância,
  calorias (as de repouso inclusas), frequência cardíaca média e máxima.
- Tipos vistos: musculação (`strength_training`), esteira, bicicleta indoor, elíptico, pular corda e mobilidade.
- O histórico disponível é curto (cerca de dois meses).
- A Dieta já calcula a caloria média por dia de cada plano (spec 137).

## Proposta

- **Lugar:** área **Treinos** no grupo Saúde (`AppModule.TRAINING`, desligada em conta nova), com **Visão geral**
  (`/treinos`) e **Treinos** (`/treinos/lista`, no padrão de Posições).
- **Sincronização:** `pnpm garmin:sync`, agendado no Mac pelo `launchd` uma vez por dia e executável à mão. O script é
  cliente do MCP da Garmin e grava pelo caso de uso da área, no usuário indicado por variável de ambiente. Relê os últimos
  14 dias (idempotente; atividade apagada na Garmin sai nessa janela); a primeira carga traz tudo. Mac dormindo: roda ao
  acordar. O app publicado não alcança o Mac, então não há botão de sincronizar na tela; a tela mostra quando foi a última.
- **Modelo:** `training_days` (um por data: totais, ativas, repouso, passos) e `training_activities` (uma por atividade da
  Garmin), com `user_id`, `OWNED_MODELS`, gatilho `touch_user_change` e padrão de camadas da spec 142.
- **Categorias** (derivadas do tipo): Academia, Cardio, Mobilidade e Outros (tipo desconhecido).
- **Regras:** o gasto do dia já inclui os treinos (nunca somar os dois); médias só com dias completos (hoje fica de fora);
  semana de segunda a domingo.
- **Visão geral:** gasto médio por dia, treinos por semana, calorias de treino por semana e horas de treino; gráfico
  semanal por categoria; gráfico de gasto médio por semana contra a caloria do plano de dieta vigente (só com a Dieta
  ligada; é o **planejado**, não o ingerido, e o saldo é estimativa). Filtros de período e categoria.
- **Lista:** data, tipo, categoria, duração, distância, calorias, FC média; filtros por período e categoria, com totais.
- **Também entra:** backup da área (`docs/backup-format.md`) e leitura `resumo_treinos` no MCP do Prumo.

## Respostas do usuário (2026-12-21)

- Sincronização por script; o **agendamento fica no repositório**: `pnpm garmin:schedule install|status|remove` gera e
  carrega o agente do `launchd` deste Mac.
- Só o que vem da Garmin, sem edição na tela por enquanto. O código fica **desacoplado e pronto para crescer** (fonte dos
  treinos atrás de uma porta, categorias num lugar só, métricas novas sem refazer as telas).
- Plano aprovado; só no ambiente local, sem commit nem publicação.

## Fora do escopo

Lançar treino à mão, séries e cargas da musculação, voltas e mapas, sono, estresse e peso da Garmin, outras contas,
publicação.

## Riscos

- Gravar na produção exige migração e publicação aprovadas; até lá o script só grava no ambiente local.
- O script roda o código do checkout: se o esquema local estiver à frente do de produção, a gravação falha.
- A autorização da Garmin pode expirar; o script registra a falha e a tela mostra a data da última sincronização.
- Dia sem usar o relógio tem gasto subestimado.

## Plano

1. Domínio, modelo, migração e casos de uso com testes.
2. Script de sincronização e agendamento no Mac.
3. Telas.
4. Backup, MCP, verificação e revisão independente.

## Verificação

`pnpm check`, unitários e integração no schema `teste`, sincronização real no ambiente local, telas em largura grande e
celular, revisão independente.

## Feito e pendente (2026-12-21)

- `pnpm check`, unitários e integração (`training`, `mcp`, `mcp-planning`, `live-marks`, `area-toggle`, `area-access`,
  `health-backup`) passaram; sincronização real no ambiente local, rodada duas vezes sem duplicar.
- Telas conferidas em 1440 px e no celular, sem rolagem lateral nem erro no console; backup exportado e conferido pela rota.
- O agendamento foi instalado em 2026-12-21; a primeira execução terminou sem erro.
- Revisão independente (subagente, somente leitura): cinco achados, todos corrigidos: pausa maior que 14 dias deixava
  buraco; o processo da Garmin herdava os segredos do app (agora ambiente mínimo e versão fixa); o saldo com a dieta
  pesava dias sem plano; resposta vazia da Garmin apagava treinos; médias dividiam por dias nunca lidos (o período agora
  termina na última sincronização, na tela e no MCP).
- Decidido pelo usuário (2026-12-21): dias em que a Garmin informa um repouso muito fora do normal saem das médias. Regra: mais que o dobro, ou menos
  que a metade, da mediana do repouso dos dias completos. O registro fica como veio, os treinos do dia contam e a tela diz quantos dias ficaram fora.

## Ajustes depois do teste do usuário (2026-12-21)

- **Barra lateral** (todas as áreas): fixa na janela, com rolagem própria que não passa para a página e posição lembrada entre as telas. A causa de ela
  sair do lugar em Treinos era a tabela oculta dos gráficos, que esticava a página; um teste de unidade impede a volta.
- **Configuração**: engrenagem no rodapé da barra e da gaveta, entre a conta e o Sair.
- **Filtros**: o período é a peça da Dieta (`PeriodFilter`, extraída para as duas); Categoria e Treino usam as listas e a folha de Posições. Ficam no endereço.
- **Tabela e gráficos**: ordem e totais nas peças extraídas de Posições (`table-parts.tsx`); a dieta planejada passou de laranja a azul, porque laranja e
  menta se confundem no daltonismo.
- **Agendamento** instalado no Mac do usuário, contra o banco local.
