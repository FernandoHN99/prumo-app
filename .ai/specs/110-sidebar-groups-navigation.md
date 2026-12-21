# 110 — Navegação por grupos na barra lateral

Estado: implementada e conferida localmente em 2026-11-09, commitada na `dev` e sem publicação.
Origem: pedido do usuário em 2026-11-09 (`/new-task`): o app cresceu, e as abas
do topo de Investimentos e de Recebimentos viraram uma segunda cópia da barra
lateral. Respostas da rodada de perguntas, no mesmo dia: Configuração no
rodapé da barra; no celular, só pela gaveta. Revisa a [081](081-module-access-and-area-navigation.md),
a [085](085-family-ledger-and-navigation-polish.md) (abas de Investimentos), a
[073](073-position-page-applied-value-and-nav-trail.md) (trilha) e a
[098](098-overtime-control.md) (abas de Recebimentos).

## Problema

Hoje a navegação tem dois níveis em lugares diferentes: a barra lateral troca
de área e as abas do topo trocam de tela dentro de Investimentos (Visão Geral,
Posições, mais a engrenagem da Configuração) e de Recebimentos (Recebimentos,
Horas extras). Previdência é uma área solta, embora seja assunto de
Investimentos. Quem só tem Investimentos nem vê a barra. O usuário pediu para
concentrar tudo na barra lateral, em grupos, e tirar as abas do topo.

## Decisões

- **Estrutura da barra** (grupo "Finanças"):
  - **Investimentos** → Visão geral (`/`), Posições (`/posicoes`), Previdência
    (`/previdencia`, só com a concessão `PENSION`);
  - **Gastos familiares** (`/gastos-familiares`): uma tela só, item simples;
  - **Recebimentos** → Visão geral (`/recebimentos`), Horas extras
    (`/recebimentos/horas-extras`).
- **Clicar no grupo** leva à primeira subpágina (Visão geral) e abre os
  subitens. Só o grupo da página atual fica aberto; não há botão de abrir e
  fechar. Um único item fica preenchido por vez (a subpágina, ou o item simples).
- **As URLs não mudam.** Muda a navegação, não o roteamento: links, favoritos e
  testes de dados seguem valendo. `/previdencia` continua com `requireModulePage("PENSION")`
  e `/recebimentos/*` com `INCOME`; a barra só esconde o que o servidor já
  recusaria (404).
- **Configuração** (`/configuracao`) é um item no rodapé da barra, acima da
  conta, fora dos grupos; a engrenagem do topo e a aba temporária da spec 073
  saem. Continua carregando `?mes=` de Investimentos. **Sem a faixa de competências**
  (ajuste pedido pelo usuário depois da primeira entrega): o topo é só a trilha
  "Configuração" e a hora das cotações; o mês da prévia de comprar e vender vem da
  URL, carregado pelo menu, e não se troca ali. Para trocar de mês, volta-se a
  Investimentos.
- **Atualização de 2026-12-07 ([spec 121](121-optional-areas.md)):** nenhuma área é mais da base; o menu mostra só as áreas que o usuário ligou na
  Configuração, e sem nenhuma o `/` leva à Configuração.
- **Barra para todos:** a barra (computador) e a gaveta (celular) existem para
  qualquer usuário com sessão, também para quem só tem Investimentos (revisa a
  081, que a escondia com uma área só). Sem as abas, ela é o único caminho.
- **Sem abas no topo.** Investimentos ganha uma faixa fina com o hambúrguer
  (celular), a **trilha** "Investimentos › Posições › Porquinho" e a hora das
  cotações. A trilha substitui a pílula "Você está em" da 073: a posição e as
  cotações viram o último trecho, e "Posições" vira link de volta. Na
  Configuração a trilha é só "Configuração".
- **Recebimentos, Gastos familiares e Previdência** não ganham faixa: já têm
  título grande. O hambúrguer fica no título (como hoje) e o texto pequeno de
  cima passa a nomear o pai da tela: "Investimentos" na Previdência,
  "Recebimentos" nas Horas extras, "Finanças" nas demais.
- **Barra recolhida (72 px):** só ícones; o grupo ativo mostra os ícones dos
  subitens logo abaixo do dele, com o nome no `title`.
- **Celular:** a gaveta mostra a mesma árvore e fecha ao escolher uma tela.
  Trocar de subpágina custa um toque a mais que antes; a trilha no topo diz onde
  o usuário está.
- **Posições lembra o ativo aberto** (pedido do usuário depois da primeira entrega). A
  faixa de competências é a mesma da Visão geral a Posições, então o caminho do usuário
  atravessa as duas telas: quem abre um ativo, passa pela Visão geral e volta a Posições
  reencontra o ativo, com a competência e os filtros de volta (`?mes=`, `classe`, `ordem`).
  Regras:
  - o item "Posições" do menu leva ao ativo só vindo de **outra tela** e quando o `?mes=`
    atual é o mesmo em que o ativo foi aberto; mudando o mês no caminho, ele leva à lista do
    mês, como antes;
  - dentro de Posições o item leva à lista (como a trilha), e voltar à lista (trilha,
    "Voltar para Posições", o item do menu) apaga a memória: Posições passa a abrir na lista;
  - **visível**: enquanto vale, o item mostra o nome do ativo ao lado ("Posições · Bitcoin 01"),
    na barra, na gaveta e no título da barra recolhida; o nome é a descrição do link
    (`aria-describedby`), não parte do nome acessível;
  - guardado num cookie de sessão (`last-position`: dono, mês, endereço e nome), gravado pela
    página do ativo, apagado pela lista de Posições e lido no servidor pelo `AppFrame`. Só vale
    para o usuário que o gravou e só com endereço de página de posição (o cookie vem do
    navegador); posição inexistente não grava. Cotações e Previdência não mexem nele.
  Código: `components/product/position-memory.ts` (regra pura, com teste),
  `position-memory-sync.tsx` (`RememberPosition`, `ForgetPosition`) e `area-nav.tsx`.
- Reaproveita `sidebar-*`, `tailwind-variants` e os testids existentes
  (`area-sidebar`, `area-menu-button`, `area-menu`, `area-link-<área>`); os
  subitens ganham `page-link-<tela>`.

## Fora do escopo

- Roteamento, permissões e conteúdo das telas; título grande de cada página.
- Mover a Configuração para dentro de outra área, ou separar backup e conta
  dela.
- Recolher grupos à mão.

## Plano

1. Modelo (`src/modules/access/domain/areas.ts`): áreas com `pages`, a página de
   Configuração e `areasFor` filtrando por concessão em dois níveis; teste unitário.
2. Barra e gaveta (`area-nav.tsx`): árvore com grupo, subitens, rodapé com
   Configuração e o modo recolhido; `AppFrame` passa a receber `page` e sempre
   monta a barra quando há sessão.
3. Topo de Investimentos (`app-shell.tsx`) com a trilha (`page-trail.tsx`);
   `IncomeShell` sem faixa; textos de cima da Previdência e das Horas extras.
4. Remover o que ficou sem uso: `main-tabs.tsx`, `section-tabs.tsx`,
   `income-tabs.tsx`.
5. Testes de ponta a ponta com um helper que abre a gaveta no celular
   (`tests/e2e/support/area-nav.ts`), e os cenários que citavam abas e engrenagem.
6. Guia de estilos, spec 081 (nota), índice das specs e estado atual.

## Verificação

- `pnpm lint` sem avisos; `pnpm typecheck` sem erros nos arquivos desta spec (o
  único erro, em `tests/unit/mcp-catalog-query.test.ts`, é do trabalho da spec 109).
- `tests/unit/areas.test.ts` (7 testes): árvore filtrada pelas concessões, a
  Previdência dentro de Investimentos, primeira tela de cada área, `areaOfPage` e
  `findPage`.
- E2E novo `tests/e2e/area-navigation.spec.ts` e reescrito `nav-trail.spec.ts`,
  com o helper `tests/e2e/support/area-nav.ts` (abre a gaveta no celular):
  - servidor `dev` (usuário só com Investimentos), Chrome, Android e iPhone/WebKit:
    aprovados (os cenários de Previdência, Recebimentos e da barra recolhida
    pulam onde não se aplicam);
  - servidor `recebimentos-teste` (todas as áreas), Chrome e Android: Previdência
    dentro de Investimentos, Recebimentos com Horas extras e o `?ano=` na troca,
    gaveta que fecha ao escolher, barra recolhida a 72 px; `overtime.spec` (o menu
    leva às Horas extras e volta) em Chrome e iPhone.
  - ajustados e aprovados: `home`, `position-history`, `iphone-mobile-review`,
    `quote-refresh` (agora mede a trilha, e abaixo de 360 px a hora das cotações
    some do topo) e `family-expenses` (o amigo sem a concessão agora tem o menu,
    sem o link da área).
- Configuração sem a faixa de competências: `AppShell` só monta a faixa quando a tela
  passa os meses (a Configuração não passa). Como os testes usavam a faixa como sinal
  de hidratação nessa tela, o editor de metas ganhou `data-testid="target-editor"` e
  `data-hydrated`, e `home`, `target-settings-adjustments` e `settings-horizontal-overflow`
  esperam por ele (`tests/e2e/support/target-editor.ts`). Os dois cenários "alterações
  pendentes seguram a troca de mês" (`month-timeline` e `month-sheet`) perderam o sentido,
  porque só a Configuração tem alterações pendentes e ela não tem mais a faixa; saíram, e
  `area-navigation.spec.ts` cobre que não há faixa nem botão de mês ali e que as
  alterações pendentes seguram a troca de tela pelo menu. Aprovados no servidor `dev` em
  Chrome e Android (`area-navigation`, `nav-trail`, `home`, `target-settings-adjustments`,
  `settings-horizontal-overflow`, `month-timeline`, `month-sheet`) e o cenário novo
  também no iPhone/WebKit; `pnpm lint` e `pnpm typecheck` sem erros.
- Posições lembra o ativo: `tests/unit/position-memory.test.ts` (10 testes: leitura estrita do
  cookie, dono, mês, o item dentro de Posições) e, em `position-history.spec.ts`, três
  cenários (voltar ao ativo com mês e filtros pelo menu; mudar o mês na Visão geral recomeça
  na lista; voltar à lista pela trilha esquece o ativo), aprovados no servidor `dev` em
  Chrome, Android e iPhone/WebKit. Capturas da barra e da gaveta com o nome ao lado do item.
- Capturas no Chrome (barra aberta, recolhida, gaveta a 390 px): um único item
  preenchido, fio das telas, Configuração acima da conta, ícones das telas do
  grupo aberto na barra recolhida.
- **Falhas que não vêm desta spec:** `quotes-page` ("última execução do job") e
  `quote-refresh` ("não há atualização manual") esperam o card da última
  atualização, que só aparece no mês corrente; a base local termina em Out/26 e
  hoje é 09/11. `family-expenses` ("cards e lista representam a pessoa") espera
  `pessoa=` na URL e o schema de teste não tem lançamentos em Nov/26. Nenhuma toca
  a navegação; não foram comparadas com o `HEAD` anterior.
- **Não feito:** a suíte e2e completa, o build de produção (rotas e
  `next.config.ts` não mudaram) e o aparelho físico. A vista de 320 a 430 px foi
  conferida só pelos cenários de largura e pelas capturas a 390 px.
