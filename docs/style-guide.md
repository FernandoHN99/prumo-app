# Guia de estilos da aplicação

Fonte principal das regras visuais compartilhadas por todas as áreas. A revisão
de 2026-10-07 foi pedida pelo usuário após comparar Recebimentos e Gastos
familiares com as telas existentes.

## Antes de criar ou alterar uma tela

1. Compare com os componentes equivalentes já usados em Investimentos e Gastos
   familiares, incluindo estados ativo, hover, foco, desabilitado, vazio e erro.
2. Use os tokens de `src/app/globals.css` e os componentes de `src/components/ui/`,
   `src/components/product/` e dos módulos. O mesmo significado deve receber a
   mesma aparência em cards, tabelas, listas móveis, formulários e resumos.
3. A planilha é referência de dados e regras financeiras. Não reproduza suas
   cores, fontes, bordas ou formatação como direção visual da aplicação.
4. Skills de design ajudam no acabamento, mas devem respeitar este sistema
   existente. Não introduza uma paleta ou tema próprio para cada área.

## Cores por significado

Os valores exatos e suas variantes Tailwind pertencem a `globals.css`; não
copie valores hexadecimais/OKLCH para cada componente.

| Uso | Tokens e convenção |
| --- | --- |
| Fundo da aplicação | `background`; somente tema escuro |
| Superfícies e menus | `card` / `card-foreground`, `popover` / `popover-foreground`; reaproveitar `metric-card` e `premium-panel` |
| Texto principal e valores neutros | `foreground`; zero permanece neutro |
| Rótulos, legendas, textos secundários | `muted-foreground`; `muted` para superfícies discretas |
| Marca, ação principal, seleção, destaque positivo | `primary` (verde) e `primary-foreground` no botão preenchido |
| Ação secundária e destaque discreto | `secondary` / `secondary-foreground`, `accent` / `accent-foreground`, conforme o componente existente |
| Sucesso e concluído | `success` / `success-foreground`, com texto ou ícone de confirmação |
| Pendência, atenção, pagamentos | `warning`, `warning-foreground`, `warning-border` |
| Erro de validação, ação destrutiva e queda nos indicadores de investimentos | `destructive`, acompanhado de mensagem, rótulo ou sinal |
| Bordas, campos e foco | `border`, `input`, `ring`; manter o foco visível dos controles |
| Navegação lateral | Família `sidebar-*`; item selecionado e ícone seguem os estados da navegação existente |
| Séries dos gráficos e marcas associadas | `chart-up`, `chart-down` e o mapa de categorias, conforme a seção seguinte |
| Recebimentos: o que entra e sobra / o que sai | `chart-saved` (menta, igual ao `primary`) / `chart-spent` (violeta), na seção de gráficos |

Em Gastos familiares, receber/DEVE usa `primary`, pagar/DEVO usa
`warning-foreground`. Em Recebimentos (revisão de 2026-10-08), nada usa o
amarelo/laranja: o que entra e sobra é menta (`primary`/`chart-saved`) e o que
sai é violeta (`chart-spent`), no valor das saídas, nos selos e nas barras, e
o balanço negativo também é violeta. O sinal e os rótulos continuam visíveis.
Valor zero usa `foreground`, inclusive no resumo do formulário e nos totais.
Valores informativos sem direção (bruto, patrimônio) ficam neutros.

Em Previdência (revisão de 2026-10-08), o que conta a favor do limite é menta
(`primary`/`chart-saved`): aportado, o que falta aportar, os valores dos
aportes, a renda tributável e os trechos da barra de uso do limite. O que passa
do limite é violeta (`chart-spent`), no cartão, no percentual e no trecho
excedente da barra; nunca amarelo ou laranja. Os cartões de renda tributável
e limite são neutros. As linhas do holerite são selos `primary/10` quando entram
no cálculo e neutros quando ficam fora (13º, PLR); "proporcional" e "saldo
inicial" usam `accent`. O usuário achou a tela "toda branca": o ícone menta dos
cartões, tabelas com colunas de valor tingidas e barras de acumulado devolvem a
cor sem inventar paleta.

Tooltips de gráfico mostram a cor da série numa marca ao lado do nome e o
valor em texto neutro.

Nos indicadores de variação de Investimentos, conservar `primary` para alta
e `destructive` para queda, com sinal/seta. Uma saída de caixa não é, por si
só, erro nem perda de rentabilidade.

## Padrão dos cards e dos componentes core

Pedido do usuário em 2026-10-08, depois de comparar as áreas: Investimentos e
Gastos familiares, mais simples, são a referência de identidade; Recebimentos e
Previdência, detalhados demais, fugiram dela (ícone do lado errado, brilhos,
legendas em pílulas). O que é do núcleo do app se repete igual em toda área;
só o miolo das tabelas pode ter estilo próprio.

**Átomos com `tailwind-variants`** (spec 096): todo componente atômico, novo ou
alterado, declara suas variantes com `tv` (`tailwind-variants`, que usa o
`tailwind-merge` para resolver conflitos de classe). As classes ficam completas
nas variantes, para o Tailwind encontrá-las, e o chamador só escolhe a variante
(`tone`, `active`, `dense`…); `className` serve para ajuste de encaixe, não para
refazer o visual. Exemplos: `KpiCard`, `Badge`, `filterBadge`, `headerButton`,
`MonthStrip`, `YearMonthPicker`, `BottomSheet` e o `Button` de `components/ui`. O `cva` saiu do projeto.

**Regra:** antes de desenhar um card, painel, selo, legenda, botão ou filtro,
use o componente core. Se faltar uma opção, estenda o componente (tom, `dense`,
`footer`) em vez de copiá-lo para a área. Cada área reaproveita; ninguém
redefine as mesmas classes (o filtro de pessoa, de ano e o botão do topo tinham
três cópias e hoje vivem em `page-controls.ts`).

| Peça | Padrão do app | Onde fica |
| --- | --- | --- |
| Card de indicador | `metric-card rounded-2xl p-4 sm:p-5`: rótulo à esquerda (10 px, caixa alta, `tracking-[0.14em]`), **ícone à direita** num selo `size-8 rounded-lg ring-1` com o desenho duotone de 18 px, valor mono (`mt-5`, `text-2xl`), detalhe `text-xs` e, se preciso, um `footer` discreto. O ícone só ganha cor pelo tom: menta, violeta (saída, excesso) ou vermelho (queda). Gastos familiares usa o mesmo componente sem ícone (`BalanceCard` é o `KpiCard` sem `icon`); se um card tiver ícone, ele fica à direita, nunca ao lado do rótulo. | `components/product/kpi-card.tsx` (`KpiCard`); `SummaryCard` (`finance-parts.tsx`) e `BalanceCard` (`family-ledger.tsx`) são o `KpiCard` com valor em centavos |
| Valor do card | Neutro em `foreground`; cor só quando o número diz algo (alta em `primary`, queda em `destructive`, saída em `chart-spent`). `dense` reduz a fonte nas grades de duas colunas do celular. | `KpiCard` |
| Painel | `premium-panel rounded-[24px]`. Painel de gráfico ou resumo: `p-5 sm:p-7` e título `text-base font-semibold tracking-[-0.025em]`. Painel de tabela: título `text-sm`, com o total ao lado em texto discreto (`text-[11px] text-muted-foreground`, como "12 de 40"), nunca num selo. | `globals.css` |
| Brilho | Só o `ambient-glow` no canto superior direito da página. Sem manchas coloridas dentro de cards, painéis ou atrás deles. | `globals.css` |
| Legenda de gráfico | `ul` simples: amostra quadrada `size-2.5 rounded-[3px]` (série) ou redonda `size-2` (marca), texto `text-[11px] text-muted-foreground`, valores em mono. Sem pílulas, bordas ou fundos. | `balance-change-chart.tsx` |
| Selo de estado | `Badge`: pílula de 10 px em caixa alta, com o tom no significado: `primary` (a favor), `spent` (saída, excesso), `accent` (saldo inicial, proporcional), `warning` (pendência), `danger` (pede redução, como "Vender" na alocação), `neutral` (fora do cálculo). Não desenhe pílulas à mão: padding, letra e espaçamento vêm daqui. | `components/product/badge.tsx` |
| Competência | Investimentos: a faixa da Visão Geral, com cápsulas de ano e, no ano aberto, os meses (`MonthStrip`; alvos de 44 px no toque); no celular a faixa dá lugar a um botão com o mês ("Set/26") que abre os anos e os doze meses numa folha, um mês por vez (`MonthSheet`). Áreas pessoais (Gastos familiares): um cartão embaixo do título, com os anos num controle de marcador deslizante e a régua dos doze meses do ano aberto (os anos do mais recente ao mais antigo, os meses de Jan a Dez); um mês por vez ou vários (meses seguidos viram uma faixa) e "Ano todo" (`YearMonthPicker`). No celular, o seletor vira um botão de uma linha com o resumo da seleção, que abre a escolha na folha de baixo, como os filtros. Nenhuma tela desenha o seu próprio seletor de meses. | `components/product/month-strip.tsx`, `month-sheet.tsx`, `year-month-picker.tsx` |
| Folha de baixo (celular) | Uma peça só para filtros e competência: alça, título, conteúdo rolável e rodapé com o botão principal ("Ver N lançamentos") e, se preciso, "Limpar"; sem rodapé quando a escolha se resolve com um toque (a competência de Investimentos). | `components/product/bottom-sheet.tsx` |
| Telas de uma área | Não há abas no topo (spec 110): as telas de uma área são subitens dela na barra lateral (a gaveta, no celular), indentados sobre um fio fino. Clicar numa área com várias telas só abre ou fecha a lista dela, sem sair da tela atual (spec 129); por padrão fica aberta só a área atual, o que o usuário abre ou fecha é lembrado, e um único item fica preenchido (`navRow`). Área de uma tela só continua sendo um link. A barra é fixa na janela e rola separada da página; a posição dela é lembrada ao trocar de tela. Configuração é a engrenagem do rodapé, entre a conta e o Sair, e o topo dela não tem a faixa de competências; é uma página só, sem abas (backup, Conexões com o Claude e conta). Posições lembra o ativo aberto: vindo de outra tela, na mesma competência, o item leva a ele e mostra o nome dele ao lado, em texto de 11 px apagado. Investimentos tem no topo a trilha "Investimentos › Posições › Porquinho"; as áreas com título grande (Renda, com Gastos familiares; Previdência) só trocam o texto pequeno de cima pelo nome do pai e levam o hambúrguer no título. | `components/product/area-nav.tsx` (`AreaTree`), `nav-row.ts` (`navRow`), `page-trail.tsx` (`PageTrail`); árvore e concessões em `modules/access/domain/areas.ts` |
| Escolha entre poucas opções | `Segmented`: grupo de botões lado a lado ("Partir de CLT ou PJ", "Só o que recebo ou com FGTS e direitos") ou abas de um formulário (`kind="tabs"`, largura total). O ativo usa o tom dos filtros (`primary/10` e texto `primary`), alvo de 36 px no celular; `dense` é a versão baixa, para uma escolha dentro de um campo; o (i) de uma opção só aparece quando ela está selecionada. Para filtrar listas continue usando `filterBadge`. Os seletores dos gráficos e dos cards (período, Total/Classe/Moeda, Patrimônio/Rendimento, Horas/Valores) e as abas da alocação também são `Segmented` (`dense` nos gráficos); quando o grupo não cabe no componente (rótulo dentro, ativo animado), use `segmentedRoot` e `segmentedItem`, que trazem a classe `seg` e ficam fora da regra de botão grande do celular. | `components/product/segmented.tsx` |
| Dica com (i) | `InfoHint`: ícone (i) que abre um balão curto ao toque ou clique, no lugar de um parágrafo de ajuda fixo. Fecha com Esc ou fora do balão. Com `hover`, abre também ao passar o mouse, e dentro de uma opção do `Segmented` (cada opção pode ter o seu) herda a cor do botão. | `components/product/info-hint.tsx` |
| Bruto ou líquido (spec 114) | Em CLT × PJ, o campo de salário traz ao lado do rótulo um `Segmented` com `dense` ("Bruto | Líquido"): baixo, com contorno e o ativo no tom dos filtros. Só aparece o campo do lado escolhido em "Partir de"; o equivalente do outro lado fica no resultado. | `modules/compensation/ui/fields.tsx` (`SalaryField`) |
| Valor aproximado (specs 114 e 135) | Em CLT × PJ, o líquido por mês vem logo abaixo do valor principal, menor, em azul (`chart-up`, a paleta acessível de Investimentos) e com o sinal ≈, por pedido do usuário. A Calculadora de dieta usa o mesmo tom e o ≈ na variação de peso estimada por semana. São as únicas telas em que o azul marca um valor que não é alta nem queda. |
| Ferramentas (specs 114 e 135) | Grupo da barra lateral para calculadoras sem dados no servidor: CLT × PJ (`/clt-pj`) e a Calculadora de dieta (`/calculadora-dieta`, perfil à esquerda e metas à direita, empilhados abaixo de 1024 px, sem faixa fixa: depois de "Calcular metas" a tela rola até as metas no celular; o painel usa container queries para não apertar as linhas dos macros quando a barra lateral está aberta). Mesmo cabeçalho das áreas com título grande (texto pequeno "Ferramentas", título, hambúrguer no celular). Os ajustes abrem num modal (`Dialog`, como o acerto de Gastos familiares), nunca trocam o conteúdo do painel. Resultado ao lado do formulário no computador (`premium-panel`, fixo no topo); na CLT × PJ, abaixo de 1024 px, ele vai para uma faixa fixa embaixo que abre o `BottomSheet`. | `modules/compensation/ui/` |
| Saúde (spec 120) | Grupo da barra lateral com concessão (`HEALTH`); a primeira tela é Remédios (`/remedios`): título grande com o texto pequeno "Saúde", hambúrguer no título, `AdjustmentsButton` (ajustes do remédio escolhido) e o botão principal "Registrar dose" no cabeçalho. Remédios em selos (`filterBadge`) com "+ Novo remédio"; período no `YearMonthPicker`; quatro `KpiCard` neutros (Doses, Total, Dias com dose, Última dose); gráfico de barras de uma série só em `primary` (a barra não é alta nem queda, então fica fora do azul e do laranja de Investimentos), com tooltip, legenda e tabela só para leitores de tela; histórico em `premium-panel`, agrupado por dia, motivo em linha própria, lápis e lixeira. Diálogos centrados como os de Gastos familiares: registrar abre com a dose padrão e "Quando: agora", e o foco inicial é o Salvar, para o teclado do celular não abrir sozinho. | `modules/health/ui/` |
| Treinos (spec 144) | Área do grupo Saúde com **Visão geral** (`/treinos`) e **Treinos** (`/treinos/lista`). Período no `PeriodFilter` e filtros Categoria e Treino como em Posições (listas no computador, folha no celular), guardados no endereço; quatro `KpiCard` neutros; gasto por dia (`primary`) contra a dieta planejada (`chart-up`, tracejada) em linhas, com o aviso dos dias fora das médias e treinos por semana em barras empilhadas por categoria, na paleta Okabe-Ito. A lista é tabela no computador, com ordem no cabeçalho e totais no rodapé, e linhas com ponto de categoria no celular. | `modules/training/ui/` |
| Recuperação (spec 147) | Tela única do grupo Saúde (`/recuperacao`): o período do topo vale para tudo: quatro cards neutros (média do período, diferença para o anterior e último valor), um gráfico com a métrica no `Segmented` (cada dia discreto, a média em `primary`, a faixa normal da HRV ao fundo) e os dias em tabela, em cartões no celular. Na tabela, um traço fino sob o número situa o dia entre o menor e o maior valor do período (ponto em `primary`, risco na média, sem dizer se é bom ou ruim), os meses separam os dias e a coluna da métrica do gráfico fica tingida. | `modules/recovery/ui/` |
| Zonas cardíacas (spec 147) | Um tom só de `primary`, mais forte a cada zona, sempre com o número da zona escrito; limites em bpm só na legenda da Visão geral. `modules/training/ui/heart-zones.tsx`. |
| Dieta (spec 137) | Área do grupo Saúde com três telas: **Visão geral** (`/dieta`, só gráficos), **Check-ins** (`/dieta/check-ins`, a tabela e o registro; o check-in em `/dieta/check-ins/[id]`) e **Comparação** (`/dieta/comparacao`). Cabeçalho com o texto pequeno "Saúde · Dieta" e hambúrguer no título; os botões "Evento", "Nova dieta" (secundários) e "Novo check-in" (principal) só em Check-ins. Na Visão geral, o período no topo é uma linha sem painel (dois `DatePicker`, "de" e "até", e os atalhos no `Segmented` denso) e governa os quatro `KpiCard` neutros e os gráficos, todos na largura toda: peso em `primary` (ponto vazado = aproximado) com selos `filterBadge` de camadas (fases Okabe-Ito transparentes, trocas de dieta, check-ins, eventos em losango `chart-spent`); e, num quadro só, dois gráficos de barras por check-in com o mesmo eixo (`#N`) e o toque sincronizado (`syncId`): em cima as calorias divididas nos macros (proteína azul-céu, carboidrato laranja, gordura rosa), embaixo o ganho ou a perda por dia (`chart-up`/`chart-down`), com as fases no fundo dos dois. O número do check-in (`#31`) é a referência dele em toda a área e vem antes da data. Check-ins segue Posições (tabela; no celular, cartões só com número, data, fase, dieta, calorias e a seta de abrir; filtros em selos e faixa de calorias, sem caixas de seleção). O check-in é para bater o olho: cards, depois os textos em quadros recolhidos (`CollapsibleSection`, um por assunto, com o resumo ao lado do título) e por último as fotos, sempre à vista. A dieta aparece em resumo (`DayTypeTiles`: caloria, barra de macros e gramas por tipo de dia) com a diferença para a dieta anterior dentro de cada quadro (em destaque, sempre com sinal, e de quanto para quanto embaixo) e o PDF; as refeições só no diálogo "Ver refeições". A Comparação é uma tabela enxuta (`text-xs`): A, B e a diferença em negrito no fim, em grupos (Período, Peso, Dieta); embaixo, as dietas lado a lado, com os tipos de dia na mesma linha (`DayTypeLine`) e as fotos. Fotos em pares por pose; tocar abre a tela cheia, uma foto por arrastada (no celular, a foto na tela toda; no computador, numa moldura 3:4 sobre fundo desfocado) (`PhotoComparison`). Fotos e PDF pela rota da área (`<img>` sem otimização da Vercel). | `modules/diet/ui/` |
| Áreas da Configuração (spec 121) | Primeiro bloco da Configuração: painel `premium-panel` "Áreas" com um interruptor (`Switch` do Base UI, 40×24 px, ligado em `primary`) por área, agrupadas como no menu (Finanças, Saúde, Ferramentas), título, uma frase e o aviso "Precisa de Investimentos ligado." na Previdência. Salva na hora, com o resultado numa linha de status ao lado do título (`role="status"`); a chave muda antes da resposta e volta se o servidor recusar. Desligar não apaga dados. | `modules/access/ui/areas-section.tsx` |
| Atualização ao vivo (spec 122) | Nenhuma peça visível: `LiveRefresh`, no `AppFrame`, relê a tela (`router.refresh()`) quando os dados mudam fora dela, sem indicador, e adia com um diálogo aberto. Tela nova com menu já o ganha; não monte outro. | `components/product/live-refresh.tsx` |
| Ajustes de uma tela (spec 116) | Toda tela com ajustes próprios os abre pelo mesmo botão no canto do cabeçalho: `AdjustmentsButton` (botão secundário do topo, ícone `SlidersHorizontalIcon` duotone na cor primária, texto "Ajustes"), que abre um modal da tela. É assim na Visão geral (metas da carteira, `TargetSettingsDialog`, carregado ao abrir), nas Horas extras (as regras) e no CLT × PJ. Tela sem ajustes não ganha o botão. Configuração fica só com o que vale para a conta (backup, conexões, conta). | `components/product/adjustments-button.tsx` |
| Filtros de uma lista | Listas de múltipla escolha na linha dos filtros no computador (`MultiSelectFilter`, com "Limpar filtros") e, no celular, o botão "Filtros" que abre a folha de baixo (`PositionsFilterSheet`); a escolha fica no endereço. | `multi-select-filter.tsx`, `positions-filter-sheet.tsx` |
| Período de uma análise | "De" e "até" em `DatePicker` e atalhos no `Segmented` denso; o atalho que daria o mesmo que "Tudo" não aparece. Dieta e Treinos. | `components/product/period-filter.tsx` (`PeriodFilter`), `lib/period-presets.ts` |
| Tela que vem do relógio | Corpo, vazio, período no endereço e peças dos gráficos, iguais em Treinos e Recuperação. | `components/product/synced-page.tsx`, `use-period-query.ts`, `chart-parts.tsx` |
| Colunas de uma tabela | Botão "Colunas" no topo do painel da tabela, com caixas de seleção (a folha de baixo no celular); sem destaque no padrão, com a contagem e "Mostrar todas" quando algo está escondido. A escolha fica no navegador. | `components/product/column-picker.tsx` (`ColumnPicker`, `useVisibleColumns`) |
| Tabela que ordena | Linha do cabeçalho, botão de ordenar e total do rodapé, iguais em Posições e Treinos; Recuperação usa os dois primeiros. | `components/product/table-parts.tsx` (`tableHeadRow`, `SortButton`, `FooterValue`) |
| Filtros e botões do topo | Selos de filtro (ano, pessoa), botão secundário do topo e botão principal. | `components/product/page-controls.ts` (`filterBadge`, `headerButton`), `edit-dialogs.tsx` |
| Botão de anexar que preenche o formulário | Largo e em destaque, no topo do diálogo: ler holerite em PDF (Lançar mês) e anexar a folha de horas .xlsx (Declarar horas). | `highlightedButtonClass` em `edit-dialogs.tsx` |
| Cabeçalho da página | Faixa "Finanças", título `text-[2.65rem]`, linha de contagem, ações à direita, `ambient-glow`. | `family-ledger.tsx` |
| Estado vazio | Ícone num quadrado `size-12 rounded-2xl border border-border bg-card text-primary` e uma frase. | `empty-portfolio.tsx` |

**Tabelas podem ser diferentes.** Cabeçalhos agrupados, coluna de total
tingida, barra de acumulado, lista no celular e selos por linha são decisões
de cada tabela e ficam descritas na spec da área (Recebimentos e Previdência
usam todas elas). Mesmo assim, a moldura é a do núcleo (painel `premium-panel`),
o cabeçalho segue o das Posições (9 px, caixa alta), os valores são mono e as
cores saem do mapa de tons (`TONES`) em vez de valores soltos.

## Gráficos e acessibilidade

O usuário é daltônico. A [spec 038](../.ai/specs/038-colorblind-charts.md)
estabeleceu a paleta Okabe-Ito: azul `chart-up` e laranja `chart-down` para
alta/queda, com roxo nas marcas de aportes/resgates. As categorias e moedas
usam o mapa em `src/modules/portfolio/presentation/category-colors.ts`.

Essa escolha pertence ao app e deve ser preservada nos gráficos, legendas,
tooltips e marcas de movimentos associadas, **exceto em Recebimentos**, onde o
usuário pediu, em 2026-10-08, outra cor no lugar do amarelo/laranja. O par
`chart-saved` (menta, `oklch(0.79 0.15 158)`) e `chart-spent` (violeta,
`oklch(0.70 0.17 305)`) foi escolhido com a simulação de daltonismo (matrizes
de Machado, severidade 1, distância ΔE2000 entre as duas cores):

| Par | Normal | Protanopia | Deuteranopia | Tritanopia |
| --- | --- | --- | --- | --- |
| azul `chart-up` × laranja `chart-down` (Investimentos) | 54 | 51 | 54 | 54 |
| menta × laranja (o que não serve) | 42 | 16 | 18 | 59 |
| menta × azul `chart-up` | 39 | 40 | 37 | 8 |
| **menta × violeta (Recebimentos)** | **50** | **49** | **41** | **44** |

Saúde (spec 120) tem uma série só e usa `primary`, sem significado de alta ou queda.

Os dois tokens valem só em Recebimentos; os gráficos de Investimentos seguem o
azul e o laranja. Contraste do violeta com o fundo dos cards: 6,8:1. Quem
quiser outra cor para esse par deve repetir a simulação antes de trocar. Em Gastos × Poupado, cada série
mantém a cor da legenda mesmo quando o saldo fica abaixo de zero; a posição
em relação ao eixo e o valor assinado indicam o resultado.

Não transportar automaticamente a cor de uma série para cards financeiros,
totais, seleções ou formulários (em Recebimentos, menta e violeta são a
linguagem da área inteira por decisão do usuário, e não só do gráfico). A spec 038 já distingue gráficos de
indicadores textuais. Os badges de movimentos e as marcas da linha do tempo
de Investimentos têm convenção própria ligada aos gráficos; não trocar todas
as ocorrências de `chart-*` indiscriminadamente.

Cor nunca deve ser o único indicador: manter nomes das séries, sinais,
legendas, rótulos e ícones. Preserve as tabelas acessíveis dos gráficos, sempre dentro de um `<div className="sr-only">` (na própria `<table>`, a classe não limita a altura e a página estica), e o
comportamento de toque existente.

## Componentes, densidade e responsividade

- **Texto pequeno** ([spec 132](../.ai/specs/132-mobile-type-scale.md)): use `text-[length:var(--fs-9)]` a
  `--fs-13`, nunca `text-[10px]` e afins. No computador a variável vale o número do nome (os "10 px" deste guia);
  abaixo de `sm`, sobe dois (11, 12, 13, 14, 15), `text-xs` vai a 13 px, `text-sm` a 15 px e as linhas do menu a
  16 px. Campos lado a lado só a partir de `sm`.
- **Campo** ([spec 128](../.ai/specs/128-mobile-fields-and-charts.md)): todo campo de texto usa `field()` ou
  `inputClass` de `src/components/ui/field.ts` (ou `DatePicker`, `MonthPicker`, `Picker`). No toque são 44 px
  (40 px com `size: "compact"`, em tabelas e linhas densas) e texto de 16 px; o número em destaque usa
  `size: "featured"` com `data-featured`. `R$`, `%` e outras unidades presas ao campo usam `adornmentClass`.
  Não definir altura nem tamanho de texto por `className`.
- **Gráfico** (spec 128): todo gráfico do Recharts vai dentro de `ChartFrame`
  (`src/components/product/chart-frame.tsx`), que cuida do toque e impede a seleção dos rótulos. O teste
  `tests/unit/mobile-standards.test.ts` falha quando campo ou gráfico fica fora do padrão.
- Reutilizar os botões, diálogos, `DatePicker`/`MonthPicker`, seletores,
  filtros e notificações existentes, inclusive suas cores de interação.
- Filtros ativos usam contorno `primary/30`, fundo `primary/[0.08]` e texto
  `primary`; inativos usam borda padrão, fundo discreto e texto secundário.
- Tipografia sans para texto e mono/tabular para dinheiro; manter a escala
  compacta e os raios dos componentes equivalentes.
- Cabeçalhos de listas e ícones auxiliares devem ser discretos. Reduzir o
  desenho do ícone não deve eliminar seu nome acessível, foco ou área de toque.
- Em telas pequenas, conter a rolagem horizontal nas faixas que precisam
  dela (como meses); a página inteira não deve transbordar. Manter o mês
  selecionado visível e a navegação por teclado.
- Conferir tela principal, tabela, lista móvel, formulário e estados vazios
  no navegador. Animação, hover e toque seguem `globals.css` e os componentes
  existentes, incluindo movimento reduzido.

## Referências de implementação

- Tokens e superfícies: `src/app/globals.css`.
- Card de indicador, selo, faixa de competência, controles do topo e peças de
  Recebimentos/Previdência: `src/components/product/kpi-card.tsx`, `badge.tsx`,
  `month-strip.tsx`, `year-month-picker.tsx`, `bottom-sheet.tsx`, `page-controls.ts` e `finance-parts.tsx`.
- Marca e navegação: `src/components/product/area-nav.tsx`, `nav-row.ts`, `page-trail.tsx` e `app-shell.tsx`.
- Formulários e controles: `src/components/ui/` e
  `src/modules/portfolio/ui/edit-dialogs.tsx`.
- Receber/pagar, badges e totais: `src/modules/family-expenses/ui/ledger-parts.tsx`
  e [spec 085](../.ai/specs/085-family-ledger-and-navigation-polish.md).
- Gráficos: `src/modules/portfolio/presentation/category-colors.ts` e
  [spec 038](../.ai/specs/038-colorblind-charts.md).

Ao mudar uma convenção, atualize esta fonte e os componentes afetados;
outros documentos devem apenas referenciá-la.
