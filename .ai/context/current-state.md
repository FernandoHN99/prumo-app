# Estado atual do projeto

Registro corrido do que foi entregue e das decisões vigentes por área. Veio da seção
"Trabalho em andamento" do `AGENTS.md`, movida em 2026-11-04 sem alterar o texto (só os
alvos dos links, que passaram a ser relativos a esta pasta), para que o entrypoint dos
agentes fique curto: o Codex lê o `AGENTS.md` até 32 KiB, e ele já tinha 25 KiB.

- Quando o estado mudar, atualize **este arquivo**, não o `AGENTS.md`.
- O índice e o estado de cada spec ficam em [specs/README.md](../specs/README.md); em caso de
  divergência, vale a spec e, acima dela, o código.
- Este texto é cumulativo e longo de propósito: leia a seção da área em que vai mexer
  (busque pelo número da spec ou pelo nome da área), não o arquivo inteiro.


Estado em 2026-10-04: specs 016 e 028 a 062 no `main` e na produção
(detalhes em `.ai/specs/README.md`). O app está publicado na Vercel com o banco
no Neon, e o job das cotações roda como função do Neon
([Produção](production.md)).

Revisões posteriores: specs 063 a 073 no `main` e na produção desde
2026-10-05; specs 074 a 080 desde 2026-10-06. O trabalho do dia a
dia vai para a `dev`; a `main` é a produção ([fluxo de Git](../../docs/git-workflow.md)).

Em 2026-10-07 entraram as specs 081 a 087, na produção desde o mesmo dia
(deploy `<id-do-deploy>`): o app tem **áreas** (Finanças: Investimentos e Gastos
familiares). Gastos familiares só de quem tem a
concessão (`module_grants`), conferida no servidor em páginas, rotas,
ações e backup (`getFamilyDb`). **Desde 2026-12-07 todas as áreas são opcionais e o usuário as liga na Configuração**
([spec 121](../specs/121-optional-areas.md), no ar desde 2026-12-07): Investimentos e CLT × PJ viraram linhas de
`module_grants` (a migração as concede a quem já existe; conta nova as recebe), o servidor passou a conferir também Investimentos
(`getPortfolioDb`) e `pnpm auth:access` ficou para o suporte. Sem nenhuma área ligada, `/` leva à Configuração. Barra lateral no computador e hambúrguer no
celular ([spec 081](../specs/081-module-access-and-area-navigation.md)); desde a
[spec 110](../specs/110-sidebar-groups-navigation.md) ela é a **única navegação**,
para todo usuário, sem abas no topo: grupo Finanças com Investimentos (Visão geral,
Posições e, com a concessão `PENSION`, Previdência) e
Renda (Entradas e saídas, Horas extras, Gastos familiares; até 2026-12-08, "Recebimentos" e "Visão geral"), Configuração no rodapé e a trilha
"Investimentos › Posições › Porquinho" no topo de Investimentos. Desde a [spec 129](../specs/129-navigation-cash-flow-and-overtime.md),
clicar numa área com várias telas só abre ou fecha a lista (não navega); os endereços não mudaram.
Posições lembra o ativo aberto (cookie de sessão `last-position`): vindo da Visão
geral, na mesma competência, o item leva de volta a ele; mudando o mês ou voltando
à lista, recomeça na lista.
Em 2026-11-17 a barra ganhou o grupo **Ferramentas** com a área **CLT × PJ** (`/clt-pj`,
[spec 114](../specs/114-clt-pj-calculator.md), no ar desde 2026-11-18): sem dados no servidor
(opcional como as demais áreas desde a spec 121). Em "Partir de" o usuário escolhe CLT ou PJ, preenche o salário daquele lado (só o campo do lado escolhido aparece, no painel "Salário e benefícios") e vê o equivalente do outro no resultado; o botão "Ajustes", no topo à direita, abre um modal com as premissas da CLT e do PJ
em três prazos (o curto em meses, 1 ano e 5 anos), "Só o que recebo" ou "Todos os direitos". O cálculo é domínio
puro em `src/modules/compensation/domain/` (tabelas de 2026 em `parameters.ts`); a tela guarda só
um rascunho no navegador. O usuário decidiu em 2026-11-17 não guardar comparações no banco: o rascunho no navegador basta.
A página `/gastos-familiares` reproduz a planilha com filtros, saldo por pessoa
e acerto em lote ([spec 082](../specs/082-family-expenses-ledger.md)), séries
parceladas e mensais ([spec 083](../specs/083-family-expense-series.md)) e um
backup próprio, que não toca na carteira; os 494 lançamentos da planilha estão
carregados no banco local e na produção, na conta do dono ([spec 084](../specs/084-family-expenses-backup-and-load.md)).
Os ajustes de navegação, lista por mês sem checkboxes, cores e filtros
dependentes estão na [spec 085](../specs/085-family-ledger-and-navigation-polish.md).
A [spec 086](../specs/086-family-person-and-month-selection.md)
remove o quadro de saldo por pessoa: pessoa única, primeira alfabética por
padrão, badges de pessoa e mês, mês atual automático e seleção de meses
únicos ou múltiplos.
Os cenários
que gravam rodam num schema de teste (configuração `gastos-teste` do
`.claude/launch.json`).

Ainda em 2026-10-07 entraram as specs 088 a 092, com publicação na mesma
noite: duas áreas novas em Finanças, também só de `voce@exemplo.com`
(módulos `INCOME` e `PENSION`, gravados pela migração
`20261008090100_income_tables`).
- **Recebimentos** (`/recebimentos`, [spec 088](../specs/088-income-ledger.md)):
  entradas, saídas e balanço de cada mês, como a tabela do Excel, com o
  gráfico Gastos × Poupado e os holerites do mês (nome por tipo, empresa,
  período, bruto, proporcional). Backup próprio e carga da planilha
  ([spec 092](../specs/092-income-backup-and-load.md)): 21 meses e 24
  holerites no banco local; na produção o usuário importa o arquivo.
- **Previdência** (`/previdencia`, [spec 089](../specs/089-pension-pgbl-limit.md)):
  só leitura; limite de 12% da renda tributável do ano, pela data de
  recebimento de cada holerite (salário no mês seguinte ao registro; férias até
  dois dias antes do gozo; sem 13º e PLR), [spec 123](../specs/123-pension-receipt-year.md),
  que trocou o ano-base da [spec 089](../specs/089-pension-pgbl-limit.md). Contra
  os aportes das posições do tipo Previdência (saldo inicial e aportes, sem
  transferências). Sem holerite de dez do ano anterior, o painel avisa.
- Em 2026-10-08, na `dev` e na produção (deploy `<id-do-deploy>`): revisão visual de Recebimentos
  (menta e violeta no lugar do laranja, tabela com o bruto nas Entradas, taxa
  de poupança, total e média; spec 088), revisão visual da Previdência com o
  painel de uso do limite e o acumulado dos aportes (spec 089) e as reservas da
  cotação de cripto (spec 093: no app e no job desde o deployment 5 da função
  `quotesync`, de 2026-10-08, sem falhas de cotação desde então). As peças visuais comuns às duas áreas estão em
  `src/components/product/finance-parts.tsx`.
- Também em 2026-10-08, na produção, a [spec 094](../specs/094-income-hours-model.md):
  tabela `income_hour_records` com as horas do mês por tipo (normais e extras de
  50%, 75% e 100%) em três versões, a declarada, a paga e a trabalhada de
  verdade, só guardadas, sem tela. O backup de Recebimentos passou à versão 2
  (a 1 continua aceita) e há um arquivo de carga dos 11 holerites de 2026, com
  o 13º de junho, em `backups/recebimentos/recebimentos-holerites-2026-10-08.backup.json`,
  já com o líquido de julho do holerite (R$ 7.922,79) e setembro sem duplicar
  as férias (salário R$ 11.705,12 + férias R$ 1.730,77 = R$ 13.435,89).
  A migração das horas está no banco local e na produção; o arquivo de carga
  fica para o usuário importar na produção, pela página de Recebimentos.
- Ainda em 2026-10-08, na produção, a [spec 095](../specs/095-payslip-taxable-flag.md):
  cada linha do holerite tem `taxable` (checkbox "Tributável (limite do PGBL)"
  no formulário do mês, padrão pelo tipo: 13º e PLR começam desmarcados), a
  Previdência segue a marcação e o card Salário bruto mostra o bruto tributável.
  O backup de Recebimentos passou à versão 3 (as 1 e 2 continuam aceitas, com
  `taxable` pelo tipo) e o arquivo de carga foi atualizado. A migração
  `20261008170000_income_payslip_taxable` está aplicada no banco local e na
  produção (pelo build do deploy).
- O [guia de estilos](../../docs/style-guide.md) ([spec 090](../specs/090-shared-visual-language.md))
  vale para todas as áreas; Gastos familiares mostra o ano inteiro na faixa de
  meses, com os meses acima das pessoas e controles mais compactos
  ([spec 091](../specs/091-family-person-first-and-year-strip.md)).
- **Padrão dos cards e dos componentes core** (2026-10-08, pedido do usuário,
  [spec 090](../specs/090-shared-visual-language.md)): Investimentos e Gastos
  familiares, mais simples, são a referência de identidade. O card de
  indicador é um só (`KpiCard`, `src/components/product/kpi-card.tsx`: rótulo à
  esquerda, **ícone à direita**, valor, detalhe; Gastos familiares o usa sem ícone),
  sem brilhos coloridos; as
  legendas dos gráficos, os selos, os painéis, os filtros e o botão do topo
  (`page-controls.ts`) também se repetem iguais em toda área. Só o miolo das
  tabelas pode ter estilo próprio, descrito na spec da área. Quem precisar de
  uma opção que o componente não tem estende o componente, não o copia. A
  tabela está na seção "Padrão dos cards e dos componentes core" do guia de estilos.
- **Átomos com `tailwind-variants`** e **seletor de competência de Gastos
  familiares** ([spec 096](../specs/096-shared-month-strip-and-variants.md),
  2026-10-08): componente atômico novo ou alterado declara as variantes com `tv`
  (`KpiCard`, `Badge`, `filterBadge`, `headerButton`, `MonthStrip`, `Button`). A
  faixa de meses da Visão Geral é o `MonthStrip`; no celular (abaixo de `sm`) ela vira
  um botão com o mês que abre os anos e meses na folha (`MonthSheet`). Em
  Gastos familiares a competência é o `YearMonthPicker`, um cartão embaixo do
  título: os anos num controle com marcador deslizante (do mais recente ao mais
  antigo) e, embaixo, a régua dos meses do ano aberto (Jan a Dez), um mês ou
  vários (meses seguidos viram uma faixa), "Ano todo"; no celular vira um botão
  com o resumo que abre a folha (`BottomSheet`, a mesma dos filtros).
- **Horas extras** ([spec 098](../specs/098-overtime-control.md), 2026-10-08/09,
  na produção desde 2026-10-09): aba de Recebimentos
  (`/recebimentos/horas-extras`; as abas do topo saíram na spec 110) com cards,
  gráfico e a tabela dos meses (sem o quadro "Holerites"). Um **formulário
  único** por mês, como a inclusão de posição: ao declarar, etapas
  Declaração → Anexo (folha .xlsx, opcional) → Pagamento (opcional); ao clicar
  na linha, as mesmas partes em abas. Dados: `overtime_months`/`overtime_days`
  (declaração e folha) e `overtime_payments` (um por holerite, com horas por adicional; valor e DSR calculados).
  Nada de horas no formulário de Recebimentos, nem "Para conferir", nem botão de
  pagamento na linha. Conciliação derivada com a defasagem de um mês; regra
  única desde jan/26 com os adicionais da CLT; backup de Recebimentos na versão
  4; migrações `20261008231327_income_overtime` e
  `20261009010000_overtime_payments` e `20261009150000_overtime_payment_hours`. A declaração é editável, pagamentos abrem preenchidos e os valores usam a base do holerite (ou estimativa pelo bruto). Análise das planilhas e respostas do
  usuário em [Análise das folhas de horas](overtime-analysis.md); a
  carga dos dados locais na produção segue os passos da spec (o deploy não os importa). Em
  Gastos familiares, a marca de pendência do mês considera todas as pessoas
  ([spec 097](../specs/097-family-pending-month-marker.md)). Anexos de PDF e a
  leitura automática ficaram no [backlog](backlog.md).
- **Leitura de holerites com IA e ajustes de Recebimentos** (2026-11-03, pedido
  do usuário, plano em [Leitura de documentos com IA](document-ai-plan.md)):
  cinco fatias, todas implementadas, conferidas e na produção desde 2026-11-04: saídas negativas
  em Cartão, PIX e VA/VR gasto ([spec 099](../specs/099-negative-expense-values.md),
  já commitada), Outras entradas ([spec 100](../specs/100-income-other-entries.md); o FGTS de
  novembro do Dev foi movido para lá), leitura do holerite em PDF
  ([spec 101](../specs/101-payslip-pdf-reading.md): texto sem dados pessoais para o Gemini no plano
  pago, JSON conferido no código, prévia no formulário do mês), horas extras pagas pelo holerite
  ([spec 102](../specs/102-payslip-overtime-hours.md)) e PDFs anexados no armazenamento privado
  ([spec 103](../specs/103-income-document-attachments.md), R2 em produção). Falta só o que depende de
  o usuário: a chave do Gemini e o R2 estão no `.env` local e, desde 2026-11-04, na Vercel **só em
  Production** (cadastradas pelo MCP da Vercel; valem desde o deploy de 2026-11-04). O bucket privado `meu-portfolio-anexos`
  foi criado e testado de verdade, e o Gemini leu 22 dos 22 holerites reais certos (o projeto do AI Studio cobra
  por crédito pré-pago, que o usuário pagou). Sem as variáveis, a leitura avisa que não está configurada e nada é
  guardado. `DOCUMENT_STORAGE_DIR` desvia os anexos para uma pasta local: use-o em
  qualquer servidor ou teste, para nunca gravar no bucket de verdade.
  As migrações novas (`income_other_entries`, `document_extractions`, `income_documents`) estão no banco
  local e na produção (aplicadas pelo build de 2026-11-04); o backup de Recebimentos está na versão 6.
- **Novo recebimento com as horas extras pagas** (2026-11-04, pedido do usuário,
  [spec 105](../specs/105-receipt-with-paid-hours.md), na produção desde 2026-11-04): "Novo mês" virou "Novo recebimento".
  O botão Ler holerite (PDF) só existe dentro dele (em destaque) e preenche o dinheiro e a aba
  **Horas extras pagas**, gravados numa transação; excluir o recebimento leva as horas que ele pagou
  (o Desfazer as devolve). Horas extras é só declaração: a folha `.xlsx` é um botão no topo que preenche os
  campos, e os pagamentos aparecem só para ler. Sem mês declarado não se registra pagamento. Sem migração
  e sem mudar o backup. Saíram o botão do cabeçalho, o repasse por `sessionStorage`, o diálogo "Horas do
  holerite" e a ação `savePayslipHoursAction`. O que o holerite pagou **além do declarado** não se perde:
  fica no mês esperado, com o selo "além do declarado", e as Horas extras mostram "+N a mais".
- **Lançar mês** (2026-11-05, pedido do usuário, [spec 107](../specs/107-launch-month-flow.md), na `dev`, sem
  publicação): "Novo recebimento" virou **"Lançar mês"** (a área, a aba e o endereço seguem Recebimentos). O campo
  fixo "Salário líquido + extras" saiu: cada holerite tem **líquido e bruto** e as entradas formam uma **lista
  única com tipo** (Salário, Férias, 13º e PLR, com empresa e período; VA/VR e Outra entrada, só com valor; o que
  não for isso entra como Outra entrada com o nome livre, e os tipos antigos de lançamentos gravados continuam abrindo). As saídas ficaram como estavam. Escolher num lançamento novo um
  mês já lançado abre o lançamento dele (com confirmação se algo foi digitado). Migrações
  `20261105100000_income_meal_voucher_kind` e `20261105100100_income_net_per_payslip` (o líquido do mês vai para
  o holerite de Salário de maior bruto e o VA/VR vira entrada; total de entradas conferido igual antes e depois);
  as colunas antigas `net_income` e `meal_voucher` ficam sem uso até uma spec futura; backup de Recebimentos na
  versão 7, que converte as versões 1 a 6. Aplicadas no banco local; **na produção entram pelo build do deploy**.
- Dinheiro e competências das áreas pessoais ficam em `src/lib/money.ts` e
  `src/lib/competence.ts`. Os cenários com Recebimentos e Previdência rodam no
  schema `teste` (configuração `recebimentos-teste`, porta 3120), com o usuário
  de testes (`voce@exemplo.com`). Só há dois schemas: `public` e `teste`
  ([fluxo de IA](../../docs/ai-workflow.md)).
- As férias de setembro/26 já estão nos R$ 13.435,89 do holerite: o arquivo da
  spec 094 as separa (salário R$ 11.705,12 e férias R$ 1.730,77) para não
  contar duas vezes; o banco local e a produção só corrigem ao importá-lo
  (spec 088, ponto aberto resolvido).

- as cotações são atualizadas só pelo job agendado (`pnpm quotes:sync`,
  [spec 053](../specs/053-scheduled-quote-sync.md)); a abertura do app não
  consulta provedores. Na produção, ele roda de hora em hora como a função
  `quotesync` do projeto de jobs do Neon, em `aws-us-east-1`
  ([operação](../../docs/quote-sync-job.md));
- a conferência de ticker usa comprovante assinado, válido entre processos;
  a inclusão grava o preço atual e deixa histórico pendente para o job
  ([spec 063](../specs/063-ticker-verification-during-save.md)). Não há botão para
  atualizar cotações, nem em desenvolvimento ([spec 115](../specs/115-no-dev-quote-button.md)):
  localmente, `pnpm quotes:sync`. A meta Selic é informativa,
  consultada no máximo a cada 24 horas pelo job e mostrada nas duas telas
  ([spec 064](../specs/064-selic-and-dev-quotes.md));
- as posições têm movimentações sobre a base de cada mês
  ([spec 056](../specs/056-position-transactions.md)): o lápis edita só
  atributos e os valores mudam por aporte, retirada e rendimento, corrigidos no
  próprio registro e só no mês aberto, sem cascata
  ([spec 057](../specs/057-movement-form-and-attribute-pencil.md)). Regras em
  [Prompt de continuidade](position-transactions-prompt.md);
- inclusão e movimentação passam por etapas obrigatórias e conferência; a
  posição nova recebe saldo inicial automaticamente, sem escolhas contábeis
  ([spec 066](../specs/066-guided-position-and-movement-dialogs.md));
- **rendimento automático** ([spec 079](../specs/079-auto-income-prefixed-and-movement-filters.md),
  na produção desde 2026-10-06, inclusive no job do Neon):
  - abrange renda fixa e caixa em reais, com uma flag por ativo que substituiu
    a pausa global da [spec 065](../specs/065-manual-fixed-income.md);
  - a rentabilidade é de cada classificação do rateio
    (`position_allocations.rate_percent`), e a posição rende pela média dos
    fatores, ponderada pelos pesos;
  - calcula como os bancos: o pós-fixado pelo CDI diário × %, o prefixado em
    (1 + taxa)^(1/252) por dia útil, com os feriados nacionais, e cada
    movimentação rende desde o próprio dia;
  - com a flag ligada não há rendimento manual, e o job recalcula as posições;
  - sem a flag, os rendimentos continuam manuais;
  - o Prefixado entra nas subclasses e nas metas, e as movimentações têm
    filtros por tipo;
- o Tesouro Direto é cotado pelo PU Base oficial
  ([spec 061](../specs/061-treasury-direct-quotes.md)), que é só sugestão: o
  usuário pode digitar o preço dele e informar a posição em reais
  ([spec 070](../specs/070-treasury-own-value.md));
- classe, subclasse e resgate vêm da lista fixa da planilha, dependentes entre
  si; o tipo do ativo (Tesouro Direto, ETF dos EUA…) é outro campo, com coluna,
  filtro e painel na Visão geral ([spec 068](../specs/068-fixed-classification-and-asset-type.md));
- a Selic de cada competência fica no card do dólar da Visão geral e no cabeçalho
  das Cotações ([spec 067](../specs/067-selic-per-month.md)); datas usam o
  `DatePicker` do design system ([spec 069](../specs/069-date-picker-and-dialog-pickers.md));
- servidores de teste com outra pasta de build (`PRUMO_TEST_DIST_DIR`) usam
  um nome `.next-*`, ignorado pelo Git: fora dele, o Tailwind lia o cache binário
  e quebrava o CSS de todos os `pnpm dev` ([spec 072](../specs/072-dev-branch-and-local-tools.md));
- o Playwright tem o perfil `mobile-safari` (iPhone 16 Plus, WebKit)
  ([spec 062](../specs/062-iphone-mobile-review.md)); testes que preenchem
  campos esperam a hidratação (`waitForHydration`), porque o WebKit é mais lento;
- a Configuração não rola na horizontal entre 320 e 430 px: a grade do editor de
  metas tem coluna `minmax(0,1fr)` abaixo de `xl`, e a matriz de renda fixa vira
  blocos no celular ([spec 074](../specs/074-settings-narrow-width-overflow.md));
- a senha esquecida se redefine por um link enviado pelo Resend ([spec 106](../specs/106-password-reset-resend.md)):
  `RESEND_API_KEY` e `RESEND_FROM` (sem a chave, o botão "Esqueci minha senha" some), tela `/entrar/redefinir-senha`
  com a senha digitada duas vezes e link de 1 hora, de uso único. A troca encerra as sessões, por isso o cache da
  sessão no cookie está desligado (a 050 guardava 5 minutos). Os testes usam o Resend de mentira
  (`tests/support/fake-resend.mjs`, `RESEND_BASE_URL`); o remetente é `no-reply@mail.exemplo.com.br`, do domínio
  verificado no Resend em 2026-11-10 (sem `RESEND_FROM`, só o e-mail do dono da conta recebe o link);
- o MCP também aceita o ChatGPT ([spec 134](../specs/134-mcp-chatgpt.md); no ar desde 2026-12-10,
  sem teste com o ChatGPT real): os dois retornos dele em `chatgpt.com`, registro que ignora grants
  extras e responde sempre cliente público, `offline_access` sem efeito na permissão e `securitySchemes` por ferramenta.
  A revisão 2026-07-28 do protocolo não é implementada: o cabeçalho dela recebe `400` e o cliente volta ao `initialize`.
  O painel passa a "Conexões com assistentes";
- o MCP guarda fotos de check-in e o PDF da dieta ([spec 146](../specs/146-diet-files-through-mcp.md), no ar desde 2026-12-22): o
  arquivo não viaja na chamada; vem do anexo do ChatGPT, de um `PUT /api/mcp/arquivos` com código de 15 minutos ou, sem os dois, da tela;
- o MCP também calcula a Previdência e a Projeção com o mesmo código das telas, só leitura (`resumo_previdencia` e
  `projecao_patrimonio`, [spec 127](../specs/127-mcp-pension-and-projection.md); no ar desde 2026-12-08);
- o MCP cobre o que só a tela fazia ou calculava: detalhe da posição, títulos do Tesouro, metas padrão, resumo da Renda e das
  horas extras, tipo dos dias da folha, guardar e apagar o PDF do holerite, importar a folha `.xlsx` e as duas calculadoras ([spec 148](../specs/148-mcp-full-parity.md),
  2026-12-22, sem publicação). `tests/unit/mcp-screen-parity.test.ts` exige, para cada ação e rota que grava, a
  ferramenta ou o motivo de ficar só na tela;
- o Claude lê os dados do app por um MCP ([spec 109](../specs/109-mcp-read-only.md)) e, com a permissão `escrita`
  dada na tela `/autorizar`, também lança e altera dados em Investimentos, Gastos familiares e Recebimentos com horas
  extras ([spec 111](../specs/111-mcp-write.md), 27 ferramentas, no ar desde 2026-11-11, PR #5; revisão do Codex feita e
  corrigida, falta o teste do usuário com o Claude real). As ferramentas de escrita chamam a camada `application/` das telas (Gastos e Recebimentos
  conferem a concessão da área em toda chamada, também na primeira etapa), apagar/liquidar/fechar mês/excluir pessoa/apagar
  mês de Recebimentos ou de horas extras pedem duas etapas (código assinado), cada gravação devolve o antes e o depois
  (cortado em 100 linhas por lista; apagar em Gastos é limitado a 100 lançamentos por chamada) e não há `desfazer`. Sem anexos em PDF e sem leitura de PDF por aqui, mas apagar um
  mês de Recebimentos apaga os PDFs dele, e isso não volta (a primeira etapa avisa). Conexões anteriores seguem só de leitura até reautorizar. Leitura:
  `POST /api/mcp` (Streamable HTTP sem estado, JSON-RPC escrito à mão, sem o SDK), com OAuth 2.1 (código + PKCE S256,
  registro dinâmico só para o claude.ai, o chatgpt.com e o localhost, tokens opacos guardados como hash, renovação que gira) em
  `/.well-known/oauth-*`, `/api/oauth/*` e a tela `/autorizar`, que fica atrás do login. O `proxy.ts` deixa passar
  `api/mcp`, `api/oauth` e `.well-known` (têm autenticação própria). O usuário é o da conta que autorizou, e cada
  chamada roda como ele (`runAsUser`), com as concessões por área conferidas na hora. Tabelas expostas e excluídas:
  `src/modules/mcp/domain/catalog.ts`, e um teste obriga todo modelo novo do Prisma a ser decidido. Tabelas
  `mcp_*` fora do backup. Trocar a senha desconecta os assistentes. Em Configuração › Geral, o painel "Conexões com assistentes"
  mostra o comando de conexão, a permissão de cada conexão e o botão "Desconectar". Teste: servidor `mcp-teste` (porta 3140,
  schema `teste`);
- o app tem login e mais de um usuário ([spec 050](../specs/050-login-and-user-data.md)):
  as tabelas da carteira têm `user_id`, e o código lê e grava pelo cliente com
  escopo (`getUserDb`, em `src/lib/user-db.ts`); as cotações automáticas são de
  todos, e a digitada à mão é do usuário ([spec 051](../specs/051-shared-automatic-quotes.md)).
  Não há atualização manual de cotações;
- o banco local foi recriado em 2026-10-03, com a autorização do usuário, e
  tem o histórico preparado no passo pré-produção ([spec 041](../specs/041-history-preparation.md))
  restaurado no usuário de testes, `voce@exemplo.com`, cuja senha está no `.env`.
  Os testes de interface entram com ele e usam os valores dele;
- a Configuração é uma página só, sem abas ([specs 112](../specs/112-settings-sections-and-unified-backup.md) e
  [116](../specs/116-adjustments-button-and-target-modal.md)): Backup dos dados com o histórico de importações, Conexões
  com o Claude e a conta com o botão Sair. Os ajustes de cada tela ficam **na própria tela, atrás do botão "Ajustes"**
  (`AdjustmentsButton`, mesmo texto e ícone em todas): as **metas da carteira** abrem em modal na Visão geral
  (`/?ajustes=1`; `/configuracao?secao=investimentos` redireciona para lá), as regras das horas extras (antes "Regras") e o
  CLT × PJ. Telas sem ajustes não ganham o botão. O histórico de backups
  importados saiu de Investimentos para a Geral e mostra, por importação, as áreas restauradas (tabela `backup_import_logs`,
  migração `20261117120000_backup_import_log`, **na produção só pelo build do deploy**; fora dos backups e do MCP). Importar
  é o botão verde; Exportar abre um modal com as áreas. Nos dois se escolhem as partes de Investimentos, Renda e Dieta e se as fotos e os PDFs vão junto
  ([spec 145](../specs/145-backup-groups-and-files-choice.md), 2026-12-21, sem publicação). Gastos familiares e Recebimentos não têm seção própria: sem o backup,
  não sobrou configuração deles (Regras de horas extras e pessoas ficam nas telas);
- **Custo e rendimento em dólar** ([spec 113](../specs/113-usd-cost-and-dollar-return.md), no ar desde 2026-11-16, PR #6;
  histórico dos ETFs corrigido no mesmo dia): nas posições cotadas em dólar (ETFs e ações dos EUA; não o caixa em dólar), cada compra, venda e saldo
  inicial guarda o valor em US$ e o câmbio (`position_transactions.amountUsd` e `exchangeRateBrl`, com a origem
  `INFORMED` ou `ESTIMATED`); sem eles, a leitura estima pelo dólar diário (`daily_quotes`, até 7 dias para trás, nunca o do
  mês) e o card marca "aproximado". O card "Rendimento" abre o detalhamento em dólar (`position-usd-breakdown.tsx`).
  `pnpm exec tsx .private/scripts/usd-history.ts` completa o dólar diário e corrige o histórico dos ETFs (dry-run por padrão). Os números em reais
  não mudaram;
- **Correções da revisão de Investimentos** ([spec 117](../specs/117-investments-review-fixes.md), na `dev`, código no commit `bedf492`, **sem publicação**; duas migrações, `20261118100100_investment_checks` e `20261118100200_portfolio_undo_entries`, que na
  produção só entram pelo build do deploy):
  - toda gravação que muda posições de um mês segura a linha da competência (`lockMonths`, `SELECT … FOR UPDATE`, em ordem
    de data e id): edição pelo app e pelo MCP, desfazer, fechar ou abrir o mês, virada, clonagem, restauração do backup,
    reprecificação das cotações e a rodada do job de CDI, que agora é uma transação (a busca no Banco Central fica fora
    dela). Antes, aportes simultâneos na mesma posição perdiam saldo. Protocolo para quem trava mais de um mês: primeiro os
    bloqueios consultivos (virada, clonagem e restauração), depois **todos** os meses de uma vez, nunca um e depois outro;
    a virada trava a origem e os rascunhos que fecha, e a restauração, os meses do usuário antes de apagar;
  - o lote do MCP roda os itens em ordem; CHECK nas tabelas de Investimentos (quantidades e valores não negativos,
    aporte, retirada e saldo inicial positivos, câmbio e US$ positivos, competência no dia 1, pesos e metas de 0 a 1,
    tolerância de 0 a 20); a soma dos pesos e das metas segue só na aplicação;
  - o desfazer das telas está no banco (`portfolio_undo_entries`, dez minutos, consumido na transação da restauração; fora
    do backup e do MCP) e as gravações do MCP não o guardam (`runAsUser(…, { undo: false })`); `family-expenses` e
    `income` ainda têm o desfazer em memória (fora desta spec);
  - os leitores da carteira (`getOverviewData`, `getAllocationOverview`, `getPortfolioMonths`, `getPositionHistory`) não
    engolem mais erro: erro de banco sobe, nulo é "sem dados". A home lê o histórico uma vez (`buildAllocationOverview` é
    pura), e os totais por competência e por classe vêm somados pelo banco;
  - no MCP, `visao_geral_investimentos` e `alocacao_vs_metas` devolvem dinheiro como texto com duas casas
    (`src/modules/mcp/application/investment-views.ts`), a competência inexistente e a sem posições têm resposta própria, e
    `diferente` traz também as linhas nulas das colunas opcionais (nulabilidade lida do texto do esquema embutido no
    Prisma, `readNullableFields`);
  - "hoje" e o mês corrente são os do relógio de São Paulo (`calendarDay`, `currentReferenceMonth`), não os do processo.
    Em 2026-11-18 a [spec 119](../specs/119-areas-audit.md) levou o mesmo relógio às áreas pessoais (`currentCompetence` e
    `localToday`, fonte única `BUSINESS_TIME_ZONE` em `src/lib/competence.ts`); só os valores padrão de data dos formulários
    seguem o relógio do navegador, de propósito;
- **Auditoria das demais áreas** ([spec 119](../specs/119-areas-audit.md), na `dev`, sem commit nem publicação, sem
  migração): desempenho medido por tela, código legado, documentos e cálculos de Gastos familiares, Recebimentos,
  Previdência, CLT × PJ, Configuração e MCP. Feitos: relógio de São Paulo nas áreas pessoais, `pnpm check` verde (o ESLint
  ignora `.agents/skills/**`), dez exports sem uso removidos e os documentos corrigidos, com o mapa de como as áreas se
  relacionam em `docs/architecture.md`. A pedido do usuário também: as concessões de acesso são lidas uma vez por pedido de
  tela (`assertModuleAccess` usa o cache de `accessOf`; fora da renderização cada chamada ainda lê o banco, então revogar vale
  logo), `getWorkMonthsForPayment` não lê os dias das horas extras e a Previdência lê só os holerites, sem o líquido. Aguardam
  decisão do usuário (tabela da spec): o resumo das cotações do cabeçalho (7 consultas por tela de Investimentos), mover peças de interface de
  `portfolio/ui` para `src/components/product`, as pessoas de Gastos familiares sem tela de renomear e excluir, as colunas
  sem uso de `income_months` e as pastas `.next-*` antigas;

- o backup ([spec 052](../specs/052-per-user-backup.md)) exporta e restaura a
  carteira do usuário pela Configuração ou por `pnpm backup:export --user` e
  `pnpm backup:restore --user`; os arquivos ficam em `backups/`, fora do Git.
  Desde a [spec 112](../specs/112-settings-sections-and-unified-backup.md) (2026-11-16, na `dev`, sem publicação) o
  backup é **um só**, na Configuração: o usuário marca as áreas (Investimentos, Gastos familiares e
  Recebimentos, as duas últimas com a concessão) e baixa um arquivo `meu-portfolio-backup-completo`, um envelope sobre os
  três arquivos próprios, que seguem como eram (formato, versão e rotas); a importação aceita o completo e os arquivos
  antigos de uma área, confere todas as áreas antes de gravar e grava as marcadas uma a uma (não é atômica entre áreas).
  O arquivo é montado e dividido no navegador, para nenhum pedido passar de 4,5 MB na Vercel. Os botões "Backup" de
  Gastos familiares e Recebimentos saíram; nos estados vazios há o link "Importar backup" para a Configuração;
  É a única forma de carregar dados e o caminho para outro banco, como o de
  produção. A importação do Excel saiu ([spec 047](../specs/047-json-only-data.md));
- sem plano de metas, o app cria as "Metas padrão" a partir das categorias da
  carteira ([spec 048](../specs/048-default-targets-and-quotes-button.md));
- toda mudança no modelo de dados (como as transações) segue o roteiro de
  [docs/backup-format.md](../../docs/backup-format.md), que mantém o formato do
  backup e as conversões de versões antigas;
- o backup mais recente dos dados reais é
  `backups/meu-portfolio-backup-2026-10-05-movimentacoes-v3.json` (versão 5, com
  movimentações convertidas pelas regras do usuário e pelo relatório do Inter,
  [spec 071](../specs/071-backup-with-movements.md), e as liquidações das
  posições que saíram, [spec 076](../specs/076-position-liquidation.md)),
  restaurado na carteira local em 2026-10-05; o estado observado dos dados da
  produção fica em [Produção](production.md). Deploy não restaura backup.
  Nele todas as competências estão fechadas: os testes que editam ficam pulados
  até o usuário abrir um mês;
- a página da posição mostra valor aplicado (saldo inicial e aportes, menos a
  parte proporcional das retiradas), rendimento e preço médio por um custo
  médio único; o topo tem a trilha da posição e a Configuração é um item do
  rodapé da barra lateral ([spec 073](../specs/073-position-page-applied-value-and-nav-trail.md),
  revista pela [110](../specs/110-sidebar-groups-navigation.md));
- movimentar, liquidar, editar e remover ficam só na página da posição; remover
  volta à tabela do mês com Desfazer, inclusive na última posição. No celular,
  comprar e vender tem só Item e Diferença, e a Configuração não mostra a prévia
  ([spec 080](../specs/080-position-actions-on-page-and-mobile-trims.md));
- a interface não tem textos explicativos nos quadros; na página da posição, mês
  a mês e movimentações começam recolhidos, melhor e pior mês ficam no card da
  variação, e a faixa de competências mostra só os meses com a posição
  ([spec 075](../specs/075-position-page-cleanup-and-month-strip.md));
- liquidar é uma retirada total que preserva o histórico: a posição aparece no
  mês da saída como liquidada e não passa ao seguinte; remover apaga o registro.
  O rendimento soma o lucro realizado nas retiradas, e a conta corrente saiu da
  interface ([spec 076](../specs/076-position-liquidation.md));
- no celular, os filtros de Posições abrem numa folha, e as telas só trocam pelo
  menu, sem arraste ([spec 077](../specs/077-header-trail-and-mobile-filters.md));
- na Visão geral, as abas da alocação (Geral, Caixa, Renda Fixa, Renda Variável)
  escolhem o gráfico de cima e o comprar e vender de baixo; a virada de mês pedia
  confirmação até a spec 141, que a tornou automática (o job fecha o mês pelo último dia, cria o seguinte e o app
  avisa até o OK); nos gráficos de toque, a indicação some ao tirar o dedo; os
  gráficos da posição não trocam de mês no clique
  ([spec 078](../specs/078-overview-allocation-tabs-and-touch-charts.md));
- transações dentro das posições foram implementadas; a previdência, antes no
  backlog, virou a área das specs 088 e 089. Saúde (remédios) continua em
  `.ai/context/backlog.md`, fora das áreas por enquanto;
- as respostas do usuário, o backlog e o que ainda aguarda resposta estão em
  `.ai/context/ux-restructure.md`, nas seções de respostas de 2026-10-02
  (segunda, terceira e quarta rodadas) e nos ajustes de 2026-10-03;
- só um mês aberto (rascunho) aceita edição; os testes que editam procuram a
  competência aberta mais recente, e abrir um mês grava no banco;
- depois de `pnpm db:generate`, o `pnpm dev` precisa reiniciar para usar o
  cliente Prisma novo; tocar o `next.config.ts` reinicia o servidor sem
  fechar o processo.

O propósito, as restrições, as regras de cálculo e as decisões da
iniciativa estão em `.ai/context/ux-restructure.md`, e o estado de cada
fatia fica em `.ai/specs/README.md`.

Ao atualizar um ambiente local: `pnpm install`, `pnpm db:migrate`,
`pnpm db:generate` (o `migrate dev` do Prisma 7 não regenera o cliente) e
reiniciar o `pnpm dev`. O usuário autorizou os agentes a rodarem esses comandos
no ambiente local (anotado em 2026-10-08, depois de ele os executar para as
migrações das specs 094 e 095); a produção e os commits seguem pedindo
aprovação. Ao abrir, o app pergunta antes de criar as competências
que faltam (a primeira, para um usuário novo, é criada na hora); as cotações e a
meta Selic vêm de `pnpm quotes:sync`.

Para testar gravações sem tocar nos dados reais, use um schema de teste no
mesmo Postgres (ideia do usuário, spec 042): `pnpm db:test-schema create
<nome>` aplica as migrações, `DATABASE_URL="$(pnpm --silent db:test-schema url
<nome>)"` aponta qualquer roteiro para ele, e `E2E_BASE_URL` leva o Playwright
a um servidor já rodando nesse schema.

Testes de interface entram com o usuário de testes, `voce@exemplo.com`, e a senha de
`E2E_USER_PASSWORD` (projeto `setup` do Playwright, spec 050) e rodam sobre os
dados reais dele, sem gravar dados da carteira: todo
arquivo em `tests/e2e/` substitui a checagem de abertura com
`stubQuoteChecks` (`tests/e2e/support/quote-checks.ts`); os que editam
procuram um mês aberto com `openEditableMonth`
(`tests/e2e/support/position-form.ts`) e conferem o formulário sem salvar
([spec 043](../specs/043-position-form.md)). Os provedores de
cotação não são alcançáveis em ambientes de nuvem; nesses casos, verifique
com respostas simuladas e registre na spec. Os cenários de edição de cotação
só rodam quando a competência aberta tem uma cotação editável (spec 028).

As cotações seguem cadeias de provedores (spec 037): o Yahoo Finance cota a
B3 sem chave, e o Alpha Vantage, de 25 consultas por dia, fica por último.
`BRAPI_TOKEN` é opcional.

## Saúde, áreas opcionais e telas ao vivo (2026-11 e 2026-12, no ar desde 2026-12-07)

- **Saúde › Remédios** ([spec 120](../specs/120-health-medications.md)): grupo "Saúde" no menu, tela `/remedios` (concessão `HEALTH`):
  cadastro de remédios com dose padrão e unidade, registrar dose em dois toques (motivo opcional, data e hora ajustáveis), histórico por
  dia, cards e gráfico por dia ou mês; no backup único (arquivo `prumo-saude`) e no MCP (`resumo_remedios`, `salvar_remedio`,
  `registrar_doses`, `corrigir_dose`, `apagar_doses`, `excluir_remedio`). As seis fases feitas e publicadas; falta importar o histórico do WhatsApp.
- **Áreas opcionais** ([spec 121](../specs/121-optional-areas.md)): seção "Áreas" na Configuração; `module_grants` é a escolha do usuário;
  `getPortfolioDb()` confere Investimentos; `homeHref` decide para onde `/` leva quem não tem Investimentos.
- **Telas ao vivo** ([spec 122](../specs/122-live-refresh.md)): `user_change_marks` + gatilhos, `GET /api/live` e `LiveRefresh` no `AppFrame`.
- **Migrações aplicadas na produção em 2026-12-07:** `health_medications`, `area_toggle_enum`, `area_toggle_defaults` (concedeu Investimentos e
  CLT × PJ a quem já existia), `live_change_marks` e `live_change_marks_search_path` ([Produção](production.md)).
- **Projeção** ([spec 124](../specs/124-wealth-projection.md), 2026-12-07): tela `/projecao` em Investimentos, só leitura: patrimônio futuro
  com aporte (balanço médio de Recebimentos; sem a área ou sem mês completo, o que entrou na carteira) e retorno histórico, editáveis, três cenários, meta e valores nominais ou de hoje. Sem migração.
- **Rendimento na Visão geral** ([spec 126](../specs/126-overview-returns.md), 2026-12-07): cards Variação (com aportes) e Rendimento (sem aportes),
  cada um com Mês, 12 meses ou Tudo, e gráfico Patrimônio | Rendimento. A conta é a mesma da Projeção (`getMonthFlows`, Dietz modificado). A Projeção
  passou a ter deslizantes, os modos "Quanto vou ter" e "Quando chego" e as demais premissas em "Ajustes". No ar desde 2026-12-07.
- **Histórico com meses faltando e início do período por conta** ([spec 140](../specs/140-sparse-history-and-period-start.md),
  2026-12-15, no ar desde 2026-12-15): sem a competência de comparação, a Variação usa a anterior mais próxima ("desde
  Out/25 · sem Dez/25"); o Rendimento atravessa meses sem competência marcado como aproximado, e o gráfico mostra o salto
  tracejado; o início de "Tudo" e da Projeção é o de `target_plans.period_start` (Ajustes da Visão geral) ou a primeira
  competência (`PERIOD_START` saiu do código). A Projeção continua só com meses consecutivos. Grupo de metas que detalha uma
  classe sem meta pode ficar vazio. Com migração (`target_plan_period_start`); `2023-10-01` gravado no plano do usuário na publicação.

## Recuperação (2026-12-23)

[Spec 147](../specs/147-health-recovery-and-heart-zones.md): área Recuperação em Saúde (`/recuperacao`), pelo mesmo `pnpm garmin:sync` de Treinos, com
backup próprio e a leitura `resumo_recuperacao` no MCP do Prumo. O período do topo vale para cards, gráfico e tabela, e as colunas da tabela são
escolhidas por quem usa (`ColumnPicker`, guardado no navegador). Treinos ganhou o tempo em cada zona cardíaca e os passos por dia.

## Treinos (2026-12-21, na `dev` local, sem publicação)

[Spec 144](../specs/144-health-training-garmin.md): área Treinos em Saúde (`/treinos` e `/treinos/lista`), alimentada pelo
`pnpm garmin:sync` a partir do MCP da Garmin no Mac, com backup próprio e a leitura `resumo_treinos` no MCP do Prumo. O agendamento
(`pnpm garmin:schedule`) está instalado no Mac do usuário desde 2026-12-21, contra o banco local. Dias com repouso implausível ficam fora
das médias, com aviso na tela. Produção pede migração e publicação aprovadas.

## Renda (no ar desde 2026-12-08)

- [Spec 129](../specs/129-navigation-cash-flow-and-overtime.md): Recebimentos passou a se chamar **Renda** (telas Entradas e saídas, Horas extras e Gastos familiares; chaves, URLs,
  concessões e formato de backup iguais; o histórico acima usa o nome antigo). **Lançar mês** é o único lugar de entrada, com as abas Lançamento,
  Horas lançadas e Horas extras pagas; a tela Horas extras só acompanha, indica horas adiantadas e avisa as que o holerite pagou sem
  mês de trabalho. Sem migração.
- [Spec 131](../specs/131-payslip-lines.md): o holerite lido em PDF é guardado linha a linha (`income_statements` e
  `income_statement_lines`), só para consulta, no formulário do mês; o MCP consulta e grava (`salvar_holerite_detalhado`,
  `apagar_holerite_detalhado`). Backup de Recebimentos na versão 8. Com migração.

## Calculadora de dieta (no ar desde 2026-12-13)

- [Spec 135](../specs/135-diet-calculator.md): segunda ferramenta do grupo Ferramentas, **Calculadora de dieta** (`/calculadora-dieta`,
  concessão `DIET_CALCULATOR`, ligada por padrão nas contas novas; as existentes ligam na Configuração). Traz a tela de metas do NutrIA
  (TCC do usuário): TMB pela Mifflin–St Jeor, gasto pelo fator de atividade, meta pelo objetivo, proteína e gordura por g/kg e o
  carboidrato que fecha a meta, com o indicador "X de Y kcal" (meta atingida com diferença menor que 4 kcal), "Completar com …" (o
  campo vazio ou, com os três preenchidos, o carboidrato), limites "até N g" e coeficientes em "Ajustes". Domínio puro em `src/modules/diet-calculator/domain/`; a tela guarda só um
  rascunho no navegador. Migração `diet_calculator_area` (só o valor novo do enum). A rota `/dieta` fica livre para a futura aba
  "Dieta" de Saúde, que é outro trabalho.
