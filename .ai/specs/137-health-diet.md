# 137 — Saúde: Dieta (dietas, check-ins, fotos de evolução, macros e peso)

Estado: **no ar desde 2026-12-13** (fases 1 a 5). O histórico foi importado na produção no
mesmo dia, sem calorias e macros; eles foram depois, pelo cadastro de
alimentos da [spec 139](139-diet-food-catalog.md). Falta a revisão independente da fase 6. Grande e sensível: modelo de dados novo, escopo por usuário, dados de
saúde, arquivos no armazenamento e MCP com escrita. Ver "Registro das fases" para o ponto de retomada.

Origem: pedido do usuário em 2026-12-10, depois de organizar fora do app o histórico de um ano e meio com o nutricionista
(pasta `~/Dev/Organize-FitnessLife/02-Organizado`: 32 check-ins, 30 dietas, 184 fotos de check-in, ajustes, fases e
eventos, com `README.md` e `dados/dataset.json`). Quer guardar tudo no Prumo, ver a evolução do peso, as calorias e os
macros de cada dieta ao longo do tempo, comparar dietas e fotos e, principalmente, conversar com o Claude ou o ChatGPT pelo
MCP sobre o histórico, inclusive se trocar de nutricionista.

## Respostas da rodada de perguntas (2026-12-10)

- **Lugar:** área **Dieta** no grupo **Saúde**, ao lado de Remédios, rota `/dieta`, interruptor próprio.
- **Macros sem base de alimentos própria.** O app não mantém tabela nutricional: guarda os números. Quem os preenche é o
  assistente pelo MCP (lendo o PDF e buscando a referência) ou o usuário à mão. As ferramentas do MCP orientam a ordem de
  fontes (abaixo), para os números de dietas diferentes serem comparáveis.
- **Fotos entram nesta entrega** (armazenamento de arquivos do app: R2 na produção, pasta local no desenvolvimento).
- **Duas telas, não quatro:** "Visão geral" e "Dietas". Dieta e check-in andam juntos (cada check-in gera a dieta seguinte),
  e as fotos ficam junto deles. Comparar dietas e comparar fotos ficam dentro de "Dietas".
- **Extras escolhidos:** eventos no gráfico de peso; comparar duas dietas. Pagamentos do nutricionista e "meta × plano"
  ficaram de fora.
- **Longo prazo:** o histórico deve servir a outro nutricionista e ao chat: cada dieta guarda o profissional, e o MCP tem uma
  leitura de análise que devolve, por dieta, calorias, macros, adesão, variação de peso e eventos do período.

## Decisões

Tomadas pelo arquiteto a partir do pedido e das respostas; o usuário pode vetar qualquer uma.

### Navegação e acesso

- Valor novo `AppModule.DIET` (migração `ALTER TYPE … ADD VALUE`), interruptor "Dieta" no grupo Saúde da Configuração,
  desligado em conta nova (como Remédios). Área `key: "diet"`, grupo "Saúde", depois de Remédios, com duas telas:
  - `diet-overview` — **Visão geral**, `/dieta`;
  - `diet-plans` — **Dietas**, `/dieta/planos` (detalhe em `/dieta/planos/[id]`, comparação em `/dieta/planos/comparar?a=&b=`).
- Sem a concessão, tudo responde 404 / recusa (página, layout, ações, rotas de arquivo, backup e MCP), conferido no
  servidor por `assertModuleAccess("DIET")` num `getDietContext()`, único caminho às tabelas. Código em `src/modules/diet/`.

### Modelo (todas as tabelas com `user_id`, FKs compostas com o usuário, `OWNED_MODELS`, gatilho `touch_user_change`)

- `DietPhase` (`diet_phases`): `name` (1–60, ex.: "Cutting 2"), `kind` (enum `DietPhaseKind`: `BULKING`, `CUTTING`,
  `MAINTENANCE`, `RECOMPOSITION`, `TRANSITION`), `startDate` e `endDate` (`date`, fim nulo = em andamento), `notes`.
  Fases não se sobrepõem (regra na aplicação). A dieta não aponta para a fase: a fase de uma data é a que a contém.
- `DietPlan` (`diet_plans`): `label` (curto, ex.: "D27", único por usuário), `title`, `kind` (enum `DietPlanKind`: `PLAN`
  ou `REFEED`, o *high carb* de um dia que não interrompe o plano vigente), `professional` (texto, ex.: "Marcelo Steinle"),
  `receivedOn`, `startDate`, `endDate` (`date`; nulo = vigente), `dayStructure` (ex.: "2 médio / 3 baixo"), `cycle` (a
  sequência combinada), `waterLiters` `Decimal(4,1)`, `notes`, `sourceText` (texto extraído do PDF, para o assistente
  reler), e o arquivo original opcional (`fileKey`, `fileName`, `fileBytes`, `fileContentType`).
- `DietDayType` (`diet_day_types`): os tipos de dia do plano: `label` ("Alto", "Médio", "Baixo", "Treino", "Sem treino",
  "Todos os dias"), `daysPerCycle` (inteiro opcional, peso na média), `position`.
- `DietMeal` (`diet_meals`): `position`, `name` ("Refeição 1", "Opcional"), `optional`, `notes`.
- `DietMealItem` (`diet_meal_items`): `mealId`, `dayTypeId` (nulo = vale para todos os tipos de dia), `position`, `food`
  (texto), `quantity` `Decimal(9,2)` e `unit` (enum `DietUnit`: `G`, `ML`, `UNIT`) opcionais, `alternatives`, `rawText`, e
  os **macros do item** `kcal`, `proteinG`, `carbsG`, `fatG` (`Decimal(8,2)`, opcionais) com a **referência**
  `referenceSource` (enum `NutritionSource`: `TACO`, `TBCA`, `USDA`, `OPEN_FOOD_FACTS`, `LABEL`, `PROFESSIONAL`, `MANUAL`) e
  `referenceName` (o nome do alimento na fonte, ex.: "Frango, peito, sem pele, grelhado").
- `DietAdjustment` (`diet_adjustments`): mudanças sem PDF novo: `planId`, `date`, `kind` (texto curto), `description`.
- `DietCheckIn` (`diet_check_ins`): `date`, `kind` (enum: `INITIAL`, `FULL`, `PARTIAL`), `weightKg` `Decimal(5,2)` (opcional),
  `weightApprox`, `adherence` `Decimal(3,1)` (0–10, opcional) e `adherenceText`, `freeMeals`, `hunger` (JSON: tipo de dia →
  0–10), `digestion`, `sleep`, `gut`, `training`, `extra`, `coachFeedback`, `nextCheckInOn`, `cardio`, `freeMealRule`,
  `notes`, `report` (o relato original), `resultingPlanId` (a dieta passada depois dele, opcional, `onDelete: SetNull` não
  vale com FK composta → `NoAction` e a aplicação limpa antes de apagar a dieta).
- `DietPhoto` (`diet_photos`): `checkInId` (opcional), `takenOn`, `pose` (enum `DietPose`: `FRONT`, `LEFT`, `BACK`, `RIGHT`,
  `OTHER`), `fasted` (opcional), `fileKey`, `contentType`, `bytes`, `width`, `height`, `notes`.
- `DietEvent` (`diet_events`): `date`, `endDate` opcional, `category` (enum `DietEventCategory`: `HEALTH`, `INJURY`,
  `TRAVEL`, `FAMILY`, `SOCIAL`, `OTHER`), `description` (até 280).
- CHECKs na migração: peso entre 20 e 400, adesão 0–10, macros ≥ 0 e kcal até 20000, água 0–20, textos curtos não vazios e
  com limite, `endDate >= startDate`. Sem dado do usuário na migração.

### Cálculos (domínio puro, com teste)

- **Macros do tipo de dia** = soma dos itens daquele tipo + os itens "todos os dias" (sem a refeição opcional). Item sem
  macro conta como faltando: o total mostra "parcial (N itens sem referência)".
- **Média diária da dieta** = média dos tipos de dia ponderada por `daysPerCycle` (sem peso, média simples).
- **Peso:** variação e g/dia entre check-ins consecutivos e dentro de cada dieta (primeiro check-in a partir do início
  contra o último até o fim); peso aproximado aparece marcado.
- O dia "de hoje" e as datas são as de São Paulo (`src/lib/competence.ts`).

### Telas

- **Visão geral:** KPIs (`KpiCard`): peso atual (data do check-in), variação na fase atual, g/dia do último período, kcal
  média da dieta vigente. Gráfico de peso por data com **selos para ligar e desligar camadas**: fases (faixas ao fundo),
  trocas de dieta (linhas), check-ins (pontos) e eventos (marcas com texto no tooltip). Barras de g/dia por check-in.
  Gráfico de kcal e P/C/G médios por dieta ao longo do tempo. Paleta acessível do guia (o usuário é daltônico: nada só por cor).
- **Dietas** (padrão de Posições): tabela das dietas (rótulo, período, fase, estrutura, kcal e P/C/G médios, variação de
  peso, g/dia, adesão média), *high carbs* marcados. Seleção de duas linhas → **Comparar**.
- **Detalhe da dieta:** cabeçalho com período, profissional e PDF; o check-in que a originou (relato, retorno, aeróbio,
  refeição livre); o plano em refeições × tipos de dia com quantidade, macros e fonte de cada item e o total por tipo de dia;
  ajustes; check-ins do período; **fotos do início e do fim** lado a lado por pose.
- **Comparar:** duas dietas lado a lado: kcal e macros por tipo de dia e média, diferença por refeição, peso e g/dia de cada
  uma, e as fotos na mesma pose.
- **Registrar:** "Novo check-in" (formulário com o relato e as fotos) e "Nova dieta" (metadados e PDF); o plano detalhado e
  os macros chegam pelo MCP (o assistente lê o PDF), e a tela permite corrigir um item.

### MCP

- Catálogo (`listar_tabelas`/`consultar_tabela`/`agregar_tabela`) ganha a área `dieta` com as tabelas acima.
- Leitura: `resumo_dieta` (por dieta: período, fase, kcal e macros médios e por tipo de dia, adesão média, peso inicial e
  final, g/dia, eventos do período; mesmo cálculo das telas) e `serie_peso`.
- Escrita (mesmas funções e esquemas zod da tela, "antes e depois", duas etapas com código para apagar):
  `salvar_dieta` (cria ou altera, com tipos de dia, refeições e itens), `salvar_macros_itens` (preenche macros e referência
  de itens), `registrar_checkin`, `salvar_fase`, `salvar_evento`, `registrar_ajuste`, `apagar_dieta`/`apagar_checkin`.
  Fotos não passam pelo MCP (binário): o assistente vê a lista e as datas.
- **Orientação de referência** na descrição de `salvar_dieta` e `salvar_macros_itens`: preferir **TACO** (Unicamp, 4ª ed.)
  para alimentos brasileiros in natura e preparados simples; na falta, **TBCA** (USP); depois **USDA FoodData Central**;
  produto de marca, **Open Food Facts** ou o **rótulo**. Sempre o mesmo estado (cru/cozido) que a dieta indica; informar
  `referenceSource` e `referenceName`.
- O log do servidor não grava conteúdo de dieta, peso nem relato.

### Backup e importação

- Arquivo próprio `meu-portfolio-backup-dieta`, versão 1, com todas as tabelas; as fotos e PDFs **não** vão no JSON (vão as
  chaves; o arquivo continua no armazenamento). Item "Dieta" em `BACKUP_AREAS`, documentado em `docs/backup-format.md`.
- Importação do histórico: roteiro `pnpm diet:import <pasta 02-Organizado>` que lê `dados/dataset.json` e grava pelas
  mesmas funções da aplicação, sobe as fotos principais (`principal = true`) e os PDFs ao armazenamento; idempotente (IDs
  estáveis derivados do `id` do dataset). Primeiro num schema local; na produção só com aprovação.

### Segurança e privacidade

- Tudo por `getDietContext`; arquivos servidos por rota que confere a concessão e o dono da linha; tipos de arquivo
  aceitos: JPEG, PNG, WebP e HEIC para foto (até 15 MB), PDF para dieta (até 10 MB); nome de arquivo do usuário nunca vira
  caminho. Nenhum dado de saúde vai a serviço externo nem a log. Revisão com a Security Audit em modo orientação.

## Revisão de 2026-12-11 (pedido do usuário depois de usar as telas)

Prevalece sobre as decisões acima onde elas conflitam.

- **O check-in é o pai.** Cada check-in abre um período que vai até a véspera do próximo (o último segue até hoje, "em
  andamento"). As fotos do **começo** são as do check-in; as do **fim**, as do check-in seguinte. As dietas do período
  são as que valeram em algum dia dele (com os dias de cada uma; "vinha de antes" quando começou antes), e os eventos,
  os das datas. O relato do check-in seguinte conta **como o período foi**. A fase do período é a que cobre mais dias.
  Média de calorias e macros do período: as médias das dietas pesadas pelos dias de cada uma (sem os high carbs).
- **O check-in guarda só o relato no formato pedido pelo profissional:** peso atual em jejum (e se foi aproximado; o
  anterior vem do check-in anterior), quanto seguiu a dieta e os treinos (duas notas de 0 a 10, a de treino opcional),
  "explique caso não foi um 10", refeição livre, fome por tipo de dia, digestão, sono, intestino, treino, observação
  adicional, a mensagem original (`report`) e as fotos. Saíram do check-in: tipo, texto livre da nota, retorno do
  profissional, aeróbio, refeição livre combinada, próximo check-in, observações e a dieta resultante.
- **O retorno do profissional vai para a dieta** que ele passou depois do check-in (`coachFeedback`, `cardio`,
  `freeMealRule`, `nextCheckInOn` em `diet_plans`). Quando ele não passou dieta nova (manteve), a importação o grava como
  ajuste "Retorno do check-in" na dieta vigente. Migração `20261211190000_diet_check_in_report` (move os dados e remove
  as colunas; só local até a publicação).
- **Três telas:** Visão geral (`/dieta`, só gráficos: sem botões e sem a lista de check-ins), **Check-ins**
  (`/dieta/check-ins`, a tabela com filtros e o registro; o check-in em `/dieta/check-ins/[id]`) e **Comparação**
  (`/dieta/comparacao`, dois check-ins escolhidos em seletores ou marcados na tabela). As telas de dieta avulsa
  (`/dieta/planos…`) saíram: a dieta aparece dentro do check-in.
- **Visão geral:** período no topo em duas datas ("de" e "até") com os atalhos 3M, 6M, 12M, YTD e Tudo, sem painel nem
  faixa arrastável (o usuário não gostou da faixa, 2026-12-12); vale para os quatro cards (peso no fim do período,
  variação, ritmo médio e calorias por dia, pesadas pelos dias) e para os três gráficos na largura toda. Peso (com as
  camadas) e calorias e macros (degraus na vigência de cada dieta) dividem o eixo de datas e as margens; o ganho ou a
  perda por dia tem uma barra sólida por check-in, espaçadas por igual (o usuário preferiu às faixas em degrau, 2026-12-12).
- **Check-ins:** tabela (padrão de Posições) com check-in, até quando, fase, dietas, kcal/dia, peso do começo ao fim,
  variação, ritmo, adesão (dieta / treinos do relato que fecha o período) e fotos; filtros por fase, ano e faixa de
  calorias; cartões no celular. O check-in mostra os cards, o shape do começo e do fim por pose, "Como foi o período", as
  dietas (orientações do profissional, ajustes do período, totais por tipo de dia e refeições com o lápis), os eventos e
  as mensagens; anterior/próximo, Comparar e apagar (com confirmação).
- **Comparação:** shape no dia de cada check-in (mesma pose), os números do período de cada um com a diferença e as
  dietas de cada período.

## Simplificação de 2026-12-12 (pedido do usuário)

Prevalece sobre as seções acima. Princípio do usuário: simples, para bater o olho e entender; texto e detalhe só quando
ele pede.

- **Calorias e macros (Visão geral):** uma barra por dieta; a altura é a caloria média por dia e cada cor é a parte de um
  macro nela (um eixo só, sem linha); gramas no tooltip. Com até dez barras, a caloria aparece em cima.
- **Check-ins:** sem caixas de seleção, sem botão Comparar e sem a coluna de fotos; comparar é só na aba Comparação. A
  coluna Dietas mostra a dieta do check-in, sem a anterior.
- **Check-in:** os quatro cards; depois, em quadros recolhidos (`CollapsibleSection`, o da página da posição), cada assunto
  no seu, com um resumo ao lado do título: **Dieta**, **Orientações** (aeróbio, refeição livre, próximo check-in e o
  retorno), **Como foi o período**, **Eventos** e **Mensagens**; por último as fotos, sempre à vista. A dieta do check-in é a
  que começou nele ("nova") ou a que já valia ("mantida"); a anterior é só uma linha de referência ("Antes"), como os high
  carbs (`dietsOfPeriod`). A dieta mostra por tipo de dia a caloria, a barra de macros e as gramas, e o PDF; as refeições, os
  ajustes e a correção dos números ficam no diálogo "Ver refeições".
- **Comparação:** em espelho, A à esquerda e B à direita, com o nome do dado e a diferença no meio, em blocos separados
  (Período, Peso, Dieta); fotos no fim; sem os textos do profissional.

## Melhorias de 2026-12-12 (pedido do usuário)

Prevalece sobre as seções acima.

- **Visão geral, "Calorias e resultado de cada check-in":** um quadro no lugar dos dois. As duas partes são por check-in
  (antes, uma era por dieta) e dividem o mesmo eixo, `#1`, `#2`…: em cima, as calorias médias do período do check-in,
  divididas nos macros; embaixo, na mesma coluna, o ganho ou a perda por dia até o check-in seguinte. Apontar uma mostra as
  duas (`syncId`). Dois gráficos, não dois eixos Y num só. As fases vão no fundo, como no peso. A caloria aparece em cima da
  barra: inteira se couber, em milhares ("2,7k") se não, e só no toque quando nem isso cabe (celular com muitos check-ins).
- **Check-in:** saiu o quadro Mensagens (o texto continua no banco, em `report`, mas não vai mais para a tela). Na Dieta,
  o que mudou da anterior: a diferença de calorias em cada tipo de dia de mesmo nome e a de calorias e macros na média por
  dia, com de quanto para quanto (`dietChange`); a anterior aparece com os mesmos quadros por tipo de dia e o PDF.
- **O número é a referência do check-in** (`checkInName`): título "Check-in #31", primeira coluna da tabela, eixo do gráfico,
  primeira linha e fotos da Comparação. As opções da Comparação são "#31 · 24/11/26 · Cutting · ≈ 72,4 kg" (peso do começo),
  filtráveis por qualquer parte; no celular, um campo por linha.

Conferido no navegador em 1280 px e 375 px; `tsc` e ESLint limpos; 13 unitários da Dieta e 7 de integração. Segue a pendência
do catálogo do MCP (fase 5).

## Dieta do check-in e Comparação, segunda volta (2026-12-12, pedido do usuário)

Prevalece sobre as seções acima.

- **Dieta do check-in:** a ênfase é na diferença, e por tipo de dia. Cada quadro (Médio, Baixo…) traz a caloria e a barra de
  macros da dieta e, abaixo, "Diferença para a D25": calorias, proteína, carbo e gordura, com a diferença em destaque e de
  quanto para quanto embaixo. Saiu o quadro da média por dia, que confundia; ele só volta quando as duas dietas não têm
  nenhum tipo de dia em comum. Tipo de dia novo diz que a anterior não o tinha; mudança nos dias do ciclo aparece ("antes 2").
  A dieta anterior é uma linha: datas, calorias por tipo de dia e PDF.
- **Comparação:** uma tabela só, enxuta, no lugar do espelho: A, B e a diferença no fim, em três grupos (Período, Peso e
  Dieta, média por dia), com número, data e fase no cabeçalho; depois as dietas lado a lado em linhas por tipo de dia
  (`DayTypeRows`) com o PDF; por último as fotos.

## Revisão dos componentes e do celular (2026-12-12, pedido do usuário)

- Tamanhos medidos na Dieta, em Remédios, na Calculadora de dieta, no CLT × PJ e na Configuração, em 1280 px e num iPhone
  emulado: título, botões, filtros, campos, cards e quadros iguais. Corrigidos: os campos de caloria do filtro (`compact`,
  a altura dos selos), os anos em fonte mono e as margens dos quadros da Comparação. O `Badge` ganhou altura de linha fixa no
  componente (variava 2 px conforme o texto em volta), o que vale para o app todo.
- O toque no gráfico do peso mostra só peso, diferença e g/dia, sem o nome da fase; o de calorias também perdeu a fase.
- No celular, o cartão do check-in tem só número, data, fase, dieta e calorias, com a seta que diz que abre (sem variação,
  ritmo e adesão). Os meses do gráfico do peso não se encavalam, as datas do período cabem e a legenda das fases aparece
  uma vez só.

## Dietas alinhadas e fotos em sequência (2026-12-12, pedido do usuário)

- **Comparação, dietas lado a lado:** linha a linha, com a mesma altura nos dois lados. Tipos de dia de mesmo nome ficam na
  mesma linha (baixo com baixo) e os outros se pareiam na ordem (médio com alto); o que sobra fica sem par (`pairDayTypes`).
- **Fotos (check-in e Comparação):** tocar numa foto abre a tela cheia, com uma foto por vez na mesma moldura 3:4 no centro.
  Arrastar para o lado segue pose a pose, um lado e depois o outro: frente de um, frente do outro, perfil esquerdo de um…
  No computador, também pelas setas da tela e do teclado. Em cima, a pose, de qual check-in é, a data e a posição ("2 / 8").
  **Segunda volta do mesmo dia:** no celular a foto ocupa a tela toda (`object-cover`, com o cabeçalho por cima), sem
  moldura; a moldura fica no computador, sobre fundo preto desfocado. Uma arrastada anda uma foto só, como no Instagram: a
  foto segue o dedo e, ao soltar, vai para a vizinha (15% da largura ou gesto rápido) ou volta. Com a pinça ampliada, o dedo
  move a foto. Conferido com toque emulado no Chrome e em 48 fotos: o corpo cabe, e em alguns perfis sai a ponta da mão.

## Varredura do celular (2026-12-12, pedido do usuário)

Todas as telas, os painéis abertos dos 32 check-ins, os diálogos e as fotos passaram por um detector de texto sobreposto,
cortado ou fora da tela, no WebKit, em 320, 360, 375, 393 e 430 px. Corrigido:

- **Comparação:** os macros de cada tipo de dia, que se encavalavam em telas estreitas, viraram uma linha por macro com o
  nome inteiro; as linhas das duas dietas seguem alinhadas mesmo quando um nome quebra (`subgrid`). "Recomp." no cabeçalho
  estreito. Nas opções, o peso vem antes da fase, para não ser ele o que some quando falta largura.
- **Check-in:** a dieta anterior é só "Antes", o rótulo e o PDF, juntos à esquerda (High carb igual).
- **Visão geral:** datas inteiras; o nome da fase só aparece na faixa em que cabe. **Refeições:** os macros embaixo do
  alimento, que ganha a largura.

Sobra em 360 px ou menos: o fim da fase no seletor da Comparação, com reticências.

## Fase 5 (MCP e backup) — concluída em 2026-12-12

**Onde os números ficam:** calorias, macros e a fonte são gravados em cada alimento (`diet_meal_items`). As fontes externas são consultadas
uma vez, por quem preenche; as telas e o MCP só leem o banco.

- **Backup** (fotos e PDFs entraram depois, num `.zip`: [spec 138](138-backup-with-files.md)): `prumo-dieta` v1, no arquivo completo da Configuração ([formato](../../docs/backup-format.md#dieta-arquivo-próprio)). O histórico inteiro
  (30 dietas, 904 alimentos, 32 check-ins, 130 fotos) foi e voltou idêntico pelas rotas, em 0,7 s.
- **MCP** (`src/modules/mcp/application/diet-tools.ts`), área `dieta` no catálogo com as nove tabelas. Leitura: `resumo_dieta` (por check-in, pelo número da
  tela; inclui o peso, então `serie_peso` não foi criada) e `detalhe_dieta` (refeições e ids dos alimentos). Escrita: `salvar_dieta`,
  `salvar_macros_dieta`, `salvar_checkin`, `salvar_fase_dieta`, `salvar_evento_dieta`, `salvar_ajuste_dieta` e `apagar_da_dieta` (uma só, em duas
  etapas). Alterar envia só o que muda: o resto vem do registro atual. A ordem das fontes está na descrição das ferramentas.
- **Dieta em aberto:** sem data de fim, vale até a véspera da próxima (`closeOpenPlans`). Antes, cadastrar uma dieta nova deixava as duas contando juntas.
- **Testes:** `diet-backup.test.ts` (4), `mcp-write-diet.test.ts` (5) e a suíte unitária inteira (450, com o catálogo do MCP resolvido); os gerais do MCP, do
  backup da Saúde e das áreas, no schema isolado. No navegador, importar o arquivo completo numa conta nova.

## Calorias reais — concluída em 2026-12-13

Os 904 alimentos das 30 dietas têm calorias, macros e fonte (TACO 540, TBCA 166, Open Food Facts 39, USDA 17 e 142 sem calorias a contar), gravados
na conta local do usuário. Ficam também em `02-Organizado/dados/macros_itens.json` (231 combinações de alimento e quantidade), que o
`pnpm diet:import` lê: importar em outro ambiente já leva as calorias, com as fotos. Critérios:

- vale a **primeira opção** de cada item ("arroz ou purê": arroz; "frango ou patinho": peito de frango grelhado); arroz, batata, feijão e carnes **prontos**;
- unidades pela TBCA: ovo 50 g, clara 30 g, maçã 130 g, fatia de pão 25 g; amêndoa 1,2 g; 1 ml de azeite 0,916 g; iogurte, leite e suco, 1 ml = 1 g;
- farelo de aveia e requeijão light pelo rótulo (Open Food Facts): a TACO e a TBCA não os têm crus ou light, e a USDA conta a energia das fibras de outro modo;
- legumes e verduras **à vontade** e creatina contam zero, com a explicação no item;
- estimados, com a nota no item: queijo sem quantidade (30 g), geleia sem quantidade (20 g) e o cookie do high carb (50 g).

**Confirmado pelo usuário em 2026-12-13**, depois de uma varredura de quantidades fora do padrão e dos PDFs que se contradizem:

- D13, refeição 3: os "15gr" de frango são 150 g;
- D27: 1 dia médio e 3 baixos (o PDF diz "2 dias médio" em duas refeições e "1 dia médio" em três);
- D08: a refeição 4 é só dos dias de treino, então a dieta passou a ter treino e sem treino;
- dietas de treino e sem treino sem ciclo anotado (D03, D06, D07, D08, D13, D15): 5 dias de treino e 2 de descanso na média; as outras seguem o ciclo que o profissional combinou por mensagem
  (D05 1 e 1; D09 7 médios e 9 baixos; D10 7 altos e 8 baixos; D11 3 altos e 7 baixos; D20 3 e 4).

Sem ciclo conhecido, a D02 (costas e peito / demais dias) fica com a média simples. Na D07, o arroz da refeição 3 era 2 dias com e 2 sem, e conta todo dia (cerca de 50 kcal a mais na média). Os
ajustes que o profissional fez no meio de uma dieta, sem PDF novo, ficam registrados mas não mudam as calorias dela.

Falta da fase 6: revisão independente e a importação em produção (com aprovação).

## Fora do escopo

- ~~Base de alimentos própria~~ (feita na [spec 139](139-diet-food-catalog.md)) e busca automática de valores na internet pelo app (quem busca é o assistente).
- Editor completo de plano pela tela (criar refeições e itens um a um): nesta entrega o plano chega pelo MCP ou pela
  importação, e a tela corrige item.
- Pagamentos do nutricionista; meta calórica da Calculadora (spec 135) contra o plano; medidas e bioimpedância.
- Publicação, migração e importação na produção (dependem de aprovação).

## Plano

Grande: fases conferidas uma a uma, com esta spec como ponto de retomada (sessão nova sugerida entre fases).

1. **Modelo, acesso e navegação.** `schema.prisma`, migração com CHECKs e gatilhos, `OWNED_MODELS`, `areas.ts`,
   `area-toggles.ts`, `scripts/access.ts`, páginas vazias com `requireModulePage("DIET")`, testes de áreas; schema local
   `dieta137`.
2. **Domínio e aplicação.** `domain/` (macros, médias ponderadas, séries de peso, g/dia, fases e eventos), `application/`
   (`diet-db.ts`, `diet-input.ts`, `diet-editing.ts`, `get-diet-view.ts`, arquivos), Server Actions; unitários e integração.
3. **Importação** (`pnpm diet:import`) e carga do histórico no schema local.
4. **Telas:** Visão geral, Dietas, detalhe, comparar, novo check-in e nova dieta; conferidas no navegador, largas e no celular.
5. **MCP e backup.**
6. **Fechamento:** preencher os macros das 30 dietas pelo próprio MCP (fontes na ordem combinada), E2E, revisão
   independente, `AGENTS.md` do módulo, `current-state.md`, `docs/architecture.md`, `docs/style-guide.md` e índice.

## Registro das fases

**Fase 1 (2026-12-10) — feita e conferida.**

- Feito: `AppModule.DIET`; enums `DietPhaseKind`, `DietPlanKind`, `DietUnit`, `NutritionSource`, `DietCheckInKind`,
  `DietPose`, `DietEventCategory`; modelos `DietPhase`, `DietPlan`, `DietDayType`, `DietMeal`, `DietMealItem`,
  `DietAdjustment`, `DietCheckIn`, `DietPhoto`, `DietEvent`; migração `20261211000420_health_diet` (CHECKs e os nove
  gatilhos `touch_user_change`); `OWNED_MODELS`; área `diet` em `areas.ts` (Saúde, depois de Remédios; telas
  `diet-overview` `/dieta` e `diet-plans` `/dieta/planos`), ícones no `area-nav.tsx` (`BarbellIcon`, `ChartLineUpIcon`,
  `ClipboardTextIcon`), interruptor "Dieta" em `area-toggles.ts` (fora de `DEFAULT_MODULES`), `scripts/access.ts`
  (`dieta`); `src/app/dieta/{layout,page,loading}.tsx` e `src/app/dieta/planos/{page,loading}.tsx` com
  `requireModulePage("DIET")` e estado vazio; `src/modules/diet/ui/{diet-shell,diet-header,diet-page}.tsx`; teste novo
  em `tests/unit/areas.test.ts`.
- Verificado: `tests/unit/areas.test.ts` (17 ok), `pnpm typecheck` limpo, ESLint limpo nos arquivos tocados; gatilhos
  das nove tabelas conferidos por SQL no schema `dieta137` (o teste `live-marks` só roda no schema `teste`, compartilhado
  com outras sessões, por isso não foi usado); menu e páginas conferidos no navegador (porta 3170).
- Ambiente: o worktree usa o schema local **`dieta137`** (`DATABASE_URL` do `.env` do worktree, que não vai para o Git),
  com a conta de teste `dieta137@teste.local` (senha gerada, guardada fora do repositório) com `dieta` e `saude`.
  Servidor: configuração `prumo-dieta-137` em `~/Dev/Organize-FitnessLife/.claude/launch.json` (porta 3170,
  `PRUMO_TEST_DIST_DIR=.next-dieta`, `DOCUMENT_STORAGE_DIR=.data/documents-dieta`).
- Retomar pela **Fase 2** (domínio e aplicação). Atenção na junção com a `dev`: outra sessão (spec 136) tinha
  alterações sem commit em `areas.ts`, `area-nav.tsx`, `schema.prisma`, backup e MCP; resolver os conflitos mantendo as
  duas mudanças. Numa base nova, a migração precisa ficar depois das migrações que entrarem antes.

**Fase 2 (2026-12-11) — feita e conferida.**

- Feito: `domain/` — `dates.ts` (dias "AAAA-MM-DD"), `macros.ts` (total por tipo de dia somando os itens do tipo e os de
  "todos os dias", sem refeição opcional; média diária pesada por `daysPerCycle`, ou simples sem esse dado; itens sem
  número deixam o total parcial; parte de cada macro em 4/4/9 kcal/g), `weight.ts` (passos entre check-ins e peso da
  dieta: último check-in até o início contra o último até o dia seguinte ao fim, ou até hoje na vigente), `phases.ts`
  (fase de uma data, sobreposição), `files.ts` (tipo pelos bytes: JPEG com dimensões, PNG, WebP, HEIC e PDF; chaves
  `users/<id>/dieta/...`; nome do arquivo limpo), `text.ts` (limites e rótulo normalizado). `application/` —
  `diet-db.ts` (`getDietContext`, `DietEditError`), `diet-input.ts` (esquemas zod da tela, do MCP e da importação: ids
  de quem grava = idempotência; decimais com vírgula), `diet-editing.ts` (`savePlan` com troca opcional da estrutura,
  `saveItemMacros`, `deletePlan` limpando `resultingPlanId`, `attachPlanFile`, `saveCheckIn`, `deleteCheckIn` com as
  fotos, `savePhase` sem sobreposição, `saveEvent`, `saveAdjustment`, exclusões, `savePhoto`/`updatePhotoFields`/
  `deletePhoto`, `readPhotoFile`/`readPlanFile`), `get-diet-view.ts` (`getDietOverview`, `getDietPlanList`,
  `getDietPlanDetail` com fotos do início e do fim, `compareDietPlans`, `getDietSummary` para o MCP) e `diet-routes.ts`.
  Server Actions em `src/app/actions/diet.ts`; rotas `POST /api/dieta/fotos`, `GET /api/dieta/fotos/[id]` e
  `GET|POST /api/dieta/planos/[id]/arquivo` (JSON com base64 e `rejectForeignRequest`, como Renda; leitura com
  `cache-control: private, no-store` e `sandbox`).
- Verificado: `tests/unit/diet-domain.test.ts` (10 ok), `tests/integration/diet.test.ts` (7 ok no schema `dieta137`,
  com `DIET_TEST_SCHEMA=dieta137`; cobre concessão, idempotência, escopo por usuário, rótulo único, macros e média,
  peso e g/dia, fases, fotos e exclusões), `tsc` e ESLint limpos.
- Decisão técnica: o corpo das Server Actions é pequeno, então fotos e PDF vão por rota. Na Vercel o corpo de uma função
  vai até ~4,5 MB: a tela (fase 4) reduz a foto no navegador (lado maior até 2560 px, JPEG) antes de enviar.
- Retomar pela **Fase 3** (importação do histórico, `pnpm diet:import`).

**Fase 3 (2026-12-11) — feita e conferida.**

- Feito: `scripts/diet-import.ts` (`pnpm diet:import <e-mail> <pasta 02-Organizado> [--apply]`): lê
  `dados/dataset.json`, valida tudo pelos esquemas de `diet-input.ts` e, com `--apply`, grava como o usuário pelas
  funções de `diet-editing.ts`. Ids estáveis (`sha256("dieta:<usuário>:<id do dataset>")` no formato UUID): rodar de
  novo altera, não duplica. Mapas: fases (`bulking`, `bulking_consolidacao` → `BULKING`; `cutting`, `cutting_2` →
  `CUTTING`; `recomposicao`; `transicao`), tipos de dia (o `dias_no_ciclo` mais citado no PDF), unidades, categorias de
  evento (consultoria e contexto → `OTHER`), poses; só as fotos principais (a cópia em baixa resolução fica de fora) e as
  extras ligadas a um check-in; o relato do check-in leva também as mensagens do nutricionista no período; profissional
  "Marcelo Steinle"; o texto extraído de cada PDF vai em `sourceText`. Macros vazios (fase 6, pelo MCP).
- Rótulos trocados nos PDFs, corrigidos na importação (`DAY_TYPE_FIXES`): D10, ref. 2 "Dia Médio" → alto; D15B, ref. 3
  "dias de treino" → médio e "dias sem treino" → baixo. A D27 diz "2 dias Médio" nas ref. 1–2 e "1 dia Médio" nas 3–5:
  ficou 1 (o mais citado); a confirmar com o usuário.
- Verificado no schema `dieta137` (conta `dieta137@teste.local`, arquivos em `.data/documents-dieta`): 6 fases, 30
  dietas (49 tipos de dia, 177 refeições, 904 itens, 27 PDFs), 32 check-ins, 22 ajustes, 25 eventos, 130 fotos; segunda
  execução com as mesmas contagens; peso e g/dia por dieta conferidos contra o histórico (ex.: D05 82 → 78,4 kg em 37
  dias, −97 g/dia; D21B sem check-in que a feche, então sem variação). ESLint e `tsc` limpos.
- ~~Não feito: importação na produção.~~ Feita em 2026-12-13, sem macros.
- Retomar pela **Fase 4** (telas).

**Fase 4 (2026-12-11) — feita e conferida.**

- Feito: Visão geral (`overview-workspace.tsx`): KPIs (peso atual, variação na fase, ritmo do último período, dieta
  atual), gráfico de peso com camadas liga/desliga (fases, trocas de dieta, check-ins, eventos), ganho/perda por dia e
  calorias e macros de cada dieta (`diet-charts.tsx`, todos em `ChartFrame`, com tabela para leitores de tela), últimos
  check-ins com lixeira (confirmação; leva as fotos). Dietas (`plans-list.tsx`): tabela (Estrutura e Macros a partir de
  `xl`), cartões no celular, marcar duas → Comparar. Detalhe (`plan-detail.tsx`, `/dieta/planos/[id]`): KPIs (calorias,
  macros com g/kg pelo peso de partida, peso no período, ritmo e adesão), anterior/próxima, PDF, tabela por tipo de dia
  com a média (pesada ou simples), refeições com fonte e lápis (`ItemMacrosDialog`), check-in de origem, ajustes, fotos
  do começo e do fim por pose, check-ins do período e o texto do PDF. Comparar (`compare-view.tsx`): indicadores com a
  diferença, calorias médias por refeição e as fotos do fim de cada dieta. Diálogos (`diet-dialogs.tsx`): novo check-in
  (com as quatro fotos, reduzidas no navegador a 2560 px em JPEG), evento, nova dieta (com PDF) e macros do item. Guia
  de estilos com a linha "Dieta (spec 137)".
- Verificado no navegador (porta 3170, schema `dieta137`): as quatro telas largas (1024 px) e a Visão geral no celular
  (375 px, sem transbordar); salvar macros de um item recalcula totais e média; novo check-in pela tela atualiza os
  cards; envio de foto pela rota (200) e recusa de arquivo que não é imagem (400); apagar check-in. `tsc`, ESLint e
  `tests/unit/mobile-standards.test.ts` limpos. A edição de teste foi desfeita reimportando o histórico.
- Fora desta fase: editar um check-in ou os dados de uma dieta pela tela (o MCP faz; a tela cadastra, corrige macros e
  apaga check-in); cadastrar fases pela tela (MCP e importação).
- Retomar pela **Fase 5** (MCP e backup).

**Revisão de 2026-12-11 — feita e conferida.**

- Feito: migração `20261211190000_diet_check_in_report`; `domain/periods.ts` (período, dias em comum, média pesada pelos
  dias, fase dominante); `get-diet-view.ts` reescrito em torno de `DietPeriod` (`getDietOverview`, `getDietPeriod`,
  `compareDietPeriods`, `getDietSummary`); esquemas e gravações do check-in no formato do relato e das orientações na
  dieta; importação com as duas notas ("Dieta 8 / Treinos 9"), a explicação da nota (antes não importada) e o retorno do
  profissional na dieta ou como ajuste; telas Visão geral, Check-ins, check-in e Comparação; menu com as três telas.
- Verificado: 11 unitários do domínio, 7 de integração no schema `dieta137`, `areas` e `mobile-standards`; `tsc` e
  ESLint limpos; reimportação com 32 períodos coerentes (dietas e dias, peso, ritmo, notas, explicação, eventos, fotos;
  23 dietas com retorno e 9 retornos como ajuste); navegador em 1024 px (as três telas, atalho 6M, filtro por fase,
  check-in, comparação) e 375 px sem transbordar.
- Retomar pela **Fase 5** (MCP e backup), agora sobre os períodos.

**Simplificação de 2026-12-12 — feita e conferida.** Telas no navegador em 1280 px e 375 px (gráfico em barras, tabela,
check-in com dieta nova e com dieta mantida, "Ver refeições" com o diálogo de correção por cima, Comparação); `tsc` e ESLint
limpos; 7 de integração. Pendência conhecida: o unitário "todo modelo do Prisma está exposto ou excluído de propósito" falha
desde a fase 1, até as tabelas `diet_*` entrarem no catálogo do MCP (fase 5). Macros de exemplo só no schema `dieta137`.
