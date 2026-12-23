# Decisões de arquitetura e funcionamento

Estado: base aprovada; implementação incremental autorizada.
Origem: decisões explícitas do usuário na conversa de descoberta.
Registrado em: 2026-09-21.
Última atualização: 2026-11-18 (questões em aberto resolvidas e mapa de como as áreas se relacionam; spec 119).

Este documento é a fonte principal das decisões consolidadas abaixo.
O diagnóstico do sistema existente permanece em
[Análise do Excel](../.ai/context/excel-analysis.md).

## Decisões confirmadas

### Interface e backend no mesmo projeto Next.js

Manter a interface e as funções de servidor no mesmo projeto Next.js,
com cálculos e integrações separados das telas. A organização interna
e as bibliotecas específicas ainda serão definidas.

### Ambiente de desenvolvimento

Executar Next.js diretamente no computador e PostgreSQL em Docker
durante o desenvolvimento. Esta decisão não define o empacotamento
nem a hospedagem de produção.

Atualizado em 2026-10-03: testes que gravam usam um schema próprio no mesmo
Postgres, indicado em `?schema=` na `DATABASE_URL`
([spec 042](../.ai/specs/042-data-backup.md)).

### Evolução do histórico

Guardar preços diários e posições mensais revisadas, evoluindo o
modelo da planilha. Uma atualização de preço não representa uma
mudança de quantidade.

Atualizado em 2026-10-02: a atualização de cotações e a criação do mês
são processos distintos. As cotações ficam em histórico diário por
símbolo e são atualizadas ao abrir o aplicativo, quando a última tentativa
tem mais de uma hora, ou pela seta do topo; a competência do mês corrente
é reprecificada a cada atualização
([spec 020](../.ai/specs/020-daily-quotes.md)). Também ao abrir, antes
das cotações, o aplicativo cria a competência do mês corrente e todas as
que faltarem, copiando a anterior, com a cotação do último dia de cada mês
disponível no histórico
([spec 021](../.ai/specs/021-automatic-month-rollover.md)). Desde
2026-10-06, ele pergunta antes de criar
([spec 078](../.ai/specs/078-overview-allocation-tabs-and-touch-charts.md)). Não haverá
agendamento nem tentativa de atualizar com o aplicativo desligado.

Atualizado em 2026-10-04: a atualização das cotações saiu da abertura do
aplicativo e passou a um job agendado, que roda sem o aplicativo aberto e
busca só os símbolos devidos ([spec 053](../.ai/specs/053-scheduled-quote-sync.md)).
As posições ganharam movimentações (aporte, retirada, rendimento e saldo
inicial) sobre a base de cada mês, sem correção em cascata entre competências
([specs 056 a 059](../.ai/specs/056-position-transactions.md)), e a renda fixa
a percentual do CDI é calculada pelo job a partir do CDI diário
([spec 060](../.ai/specs/060-cdi-fixed-income.md)).

Atualizado em 2026-10-03: só há atualização automática; a seta do topo e o
botão da página de cotações saíram, a pedido do usuário. As cotações
automáticas, o histórico diário e as execuções são compartilhados entre os
usuários, e a cotação digitada à mão, quando a busca falha, fica com quem a
digitou ([spec 051](../.ai/specs/051-shared-automatic-quotes.md)).

Atualizado em 2026-10-02: cada mês guarda, para cada ativo, a cotação de
fechamento, a mais recente do mês; gráficos e valorização usam essa cotação,
e as anteriores não são apagadas. Ao incluir um ativo novo, o fechamento
mensal dos últimos três anos é buscado uma vez, conforme os limites de cada
provedor ([spec 028](../.ai/specs/028-quote-rules.md) e
[spec 029](../.ai/specs/029-asset-price-history.md)). O mês corrente pode
ser finalizado, e editá-lo passa a pedir a confirmação dos meses passados
([spec 032](../.ai/specs/032-finalize-current-month.md)). Preencher meses
passados que faltam não é funcionalidade do aplicativo: é o
[passo pré-produção](../.ai/context/pre-deploy.md).

### Importação do Excel

Usar o próprio Excel como fonte da carga inicial. Preservar os dados de
origem e apresentar inconsistências encontradas para revisão, sem aplicar
correções silenciosas.

A identidade do ativo é independente da custódia. Bitcoin, USDC e qualquer
outro ativo mantido em instituições ou contas diferentes gera posições
separadas. Relatórios podem consolidar essas posições pelo ativo, sem apagar a
origem de cada saldo.

A linha inconsistente de Bitcoin de junho de 2023 permanece pendente. A carga
inicial deve preservá-la como evidência, mas não deve criar uma posição
financeira corrigida por suposição.

Atualizado em 2026-10-02: a tela de revisão dos achados foi removida a
pedido do usuário ([spec 022](../.ai/specs/022-quotes-page.md)). Os dados de
origem e os achados continuam preservados nas tabelas da importação.

Atualizado em 2026-10-03: o histórico das posições passa a vir da preparação
única do [passo pré-produção](../.ai/specs/041-history-preparation.md), feita
com o usuário a partir das tabelas exportadas da planilha: meses sem lacunas,
cotação de fechamento de cada mês buscada nos provedores e cada unificação de
ativo confirmada por ele. O Bitcoin de junho de 2023 recebeu, por resposta
dele, a quantidade de julho.

Atualizado em 2026-10-03: a importação do Excel saiu do aplicativo, com os
roteiros, as tabelas `import_batches`, `import_source_rows` e `import_issues`
e os campos de origem das linhas ([spec 047](../.ai/specs/047-json-only-data.md)).
A planilha continua preservada como referência; os dados entram e saem só
pelo backup em JSON.

### Backup dos dados

Decidido em 2026-10-03: o aplicativo exporta todos os dados num arquivo JSON
versionado e restaura um arquivo desses substituindo tudo, numa transação, só
depois de mostrar o resumo e pedir confirmação
([spec 042](../.ai/specs/042-data-backup.md)).

Atualizado em 2026-10-03: o backup é a forma oficial de carregar e levar os
dados, inclusive para o banco de produção. Cada restauração fica registrada em
`data_imports` e aparece nas versões da configuração. O formato e o roteiro
para mudá-lo junto com o modelo estão em [Formato do backup](backup-format.md)
([spec 047](../.ai/specs/047-json-only-data.md)).

### Acesso e usuários

Decisão inicial, de 2026-09-21: a primeira versão funcionava somente no
computador local e não possuía autenticação.

Atualizado em 2026-10-03: com o app publicado na Vercel, o usuário pediu login
no próprio app, e as cotações automáticas passaram a ser compartilhadas entre
os usuários ([spec 050](../.ai/specs/050-login-and-user-data.md) e
[spec 051](../.ai/specs/051-shared-automatic-quotes.md)). O login usa e-mail e
senha com Better Auth e sessões no Postgres; cada usuário tem a própria
carteira, isolada por `user_id` e por chaves estrangeiras compostas, e o
código acessa os dados pelo cliente com escopo (`src/lib/user-db.ts`). As
escolhas feitas pelo agente na ausência do usuário estão na spec 050, a
confirmar.

Atualizado em 2026-10-07: o app passa a ter áreas, agrupadas por assunto
(Finanças: Investimentos e Gastos familiares). As áreas pedem uma concessão
ligada ao id do usuário (`module_grants`). **Desde 2026-12-07 ([spec 121](../.ai/specs/121-optional-areas.md))
todas são opcionais e o próprio usuário as liga na Configuração**: `INVESTMENTS` e `CLT_PJ`, que
eram a base, também são linhas de `module_grants` (a migração as concedeu a quem já existia, e a conta nova as
recebe no gancho de criação do login); a escrita é só da Server Action `setAreaEnabledAction`, com a sessão, e
`pnpm auth:access` ficou para o suporte. Os dados continuam isolados por usuário; mudou a natureza do controle:
deixou de ser uma barreira administrada pelo dono do servidor. Sem nenhuma área, `/` leva à Configuração. Papéis (`role_grants`, hoje `ADMIN`) servem a ações
administrativas e não dão leitura dos dados de outro usuário. Páginas, rotas,
ações, consultas, backup e roteiros conferem a concessão no servidor; sem ela,
a área responde 404 ([spec 081](../.ai/specs/081-module-access-and-area-navigation.md)).
O plugin Admin do Better Auth não foi adotado.

### Organização do código

Organizar o sistema por módulos funcionais, mantendo rotas e componentes de
página como pontos de composição. Regras financeiras e casos de uso ficam fora
da interface e do acesso ao banco; integrações com Prisma e provedores de
cotação implementam essas fronteiras.

Os módulos em `src/modules/` são `portfolio` (carteira, alocação e metas),
`quotes` (cotações, CDI e Selic), `backup`, `auth`, `access` (áreas, concessões e
papéis), `family-expenses` (Gastos familiares), `income` (Renda: Entradas e saídas e Horas
extras), `pension` (Previdência, que só lê a carteira e os holerites),
`documents` (leitura de PDF com IA e armazenamento), `compensation` (calculadora
CLT × PJ), `diet-calculator` (calculadora de dieta) e `mcp` (o servidor MCP, usado pelo Claude e pelo ChatGPT). A importação do Excel, prevista no
começo, saiu na [spec 047](../.ai/specs/047-json-only-data.md). Cada módulo tem
domínio, aplicação e interface próprios. Cada fatia deve introduzir apenas as abstrações necessárias ao
comportamento implementado, com nomes explícitos, funções pequenas e testes
concentrados nas regras financeiras de maior risco.

#### Padrão de camadas (spec 142, desde 2026-12-16)

Decisão do usuário: é o padrão de **todo código novo e de cada área migrada**, no formato do repositório
`node-nest-forum-api` dele, sem Nest. O piloto é a virada automática ([spec 141](../.ai/specs/141-automatic-month-close.md)).

| Onde | O quê |
|---|---|
| `src/core/` | Primitivas comuns: `Either` (`left` erro esperado, `right` sucesso), `UseCaseError`, `UnitOfWork`, `Clock`; `entities/` (`UniqueEntityId`, `Entity`, `AggregateRoot`, `WatchedList`) e `events/` (`DomainEvents`, `runWithDomainEvents`) |
| `src/modules/<área>/domain/` | Entidades e agregados em classe (`PortfolioMonth`, `IncomeMonth`, `OvertimeMonth`, métodos que guardam as regras), eventos de domínio (`domain/events/`) e funções puras; sem Prisma, sem `next` |
| `src/modules/<área>/application/ports/` | Portas: `interface` do que o caso de uso precisa (repositórios, provedores), sem dizer como |
| `src/modules/<área>/application/use-cases/` | Casos de uso em classe, dependências pelo construtor, um `execute()` que devolve `Either` |
| `src/modules/<área>/infrastructure/prisma/` | Adaptadores das portas (`Prisma<Nome>Repository implements <Nome>Repository`), mappers e a unidade de trabalho sobre `$transaction` |
| `src/modules/<área>/composition/` | Funções-fábrica (`make<CasoDeUso>({ prisma, userId, clock })`) que ligam o caso de uso aos adaptadores |
| `tests/support/in-memory/` | Adaptadores em memória das mesmas portas, para os testes unitários dos casos de uso sem banco |

Regras:

- O usuário é **parâmetro** da fábrica (`scopedPrisma(prisma, userId)`, em `src/lib/scoped-prisma.ts`, sem sessão): o
  mesmo caso de uso serve à tela (usuário da sessão), ao MCP (dono da conexão) e ao job (cada conta). Quem lê a
  sessão é a borda (ação, rota, `application/<arquivo>.ts` de entrada), nunca o caso de uso.
- Uma transação por `execute()`: o caso de uso recebe uma `UnitOfWork<Repositórios>` e roda tudo dentro de `run`.
  Travas (`lockMonths`, bloqueios consultivos) são métodos dos repositórios.
- SQL próprio do Postgres e bloqueios consultivos podem ficar, **dentro dos adaptadores**: a portabilidade pedida é
  entre bancos Postgres (Neon, Supabase, RDS), sem migração planejada.
- Os `CHECK` e as chaves do banco ficam como rede de segurança; a regra também vive no domínio, testada.
- Portas como `interface` (sem Nest não há token de injeção); casos de uso e adaptadores como classes.
- Erro esperado da regra vai em `left` com um `UseCaseError` (mensagem em português, `code` estável); falha
  inesperada continua como exceção.
- Teste unitário do caso de uso com os adaptadores em memória; teste de integração do adaptador do Prisma no schema
  `teste`.
- As portas falam no formato do domínio (entidades, competências, centavos); a tradução para o banco é do mapper do
  adaptador (`<Nome>Mapper.toDomain` / `toPrisma`). Filhos de um agregado que entram e saem ficam numa `WatchedList`, e o
  repositório grava só a diferença.
- Um fato do domínio (`MonthClosedEvent`) é registrado pelo agregado e publicado **depois do commit**: o repositório
  entrega o agregado gravado à unidade de trabalho (`track`), que publica com `runWithDomainEvents` ou descarta no
  rollback. Quem reage é um assinante (`EventHandler`) montado na composição, como `OnMonthClosed` em
  `src/modules/notifications`; uma falha dele é registrada e não desfaz a gravação.

O código anterior segue como está até a sua fase da [spec 142](../.ai/specs/142-clean-architecture-study.md).

Instituição e conta são entidades distintas. Uma instituição pode conter uma
ou mais contas, e cada posição pertence a uma conta. Essa separação deve
existir mesmo quando a carga inicial tiver apenas uma conta conhecida na
instituição.

### Direção visual

A interface usa exclusivamente tema escuro. Sua direção é a de uma fintech
moderna, premium e confiável: superfícies grafite, contraste alto, cor de
destaque contida, tipografia precisa, números legíveis e densidade adequada a
dados financeiros. Profundidade, transições e estados interativos devem ser
discretos e funcionais.

Não haverá alternância para tema claro. O produto deve evitar aparência de
landing page, efeitos decorativos excessivos e valores financeiros fictícios.

A interface não deve narrar o andamento da implementação, roadmap técnico ou
estado das specs. Esses registros pertencem a `.ai/` e à conversa. Cada tela
do aplicativo deve ajudar o usuário a consultar, revisar ou administrar dados
financeiros reais.

### Navegação e competência selecionada

A navegação principal ficava no topo, em abas: Visão Geral e Posições, com a
configuração da carteira em um acesso próprio. A aba de alocação foi
incorporada à Visão Geral na reestruturação da UX. Até 2026-10-07 não havia barra lateral.

Atualizado em 2026-10-07, a pedido do usuário: com mais de uma área liberada,
há barra lateral no computador (recolhível) e menu hambúrguer no celular para
trocar de área; as abas do topo continuavam sendo as páginas de cada área
([spec 081](../.ai/specs/081-module-access-and-area-navigation.md)).

Atualizado em 2026-11-09, a pedido do usuário ([spec 110](../.ai/specs/110-sidebar-groups-navigation.md)):
as abas saíram e a barra lateral (a gaveta, no celular) é a única navegação, para
todo usuário, como uma árvore: cada área abre as próprias telas (Investimentos:
Visão geral, Posições, Previdência; Renda, antes "Recebimentos": Entradas e saídas, Horas extras, Gastos familiares), e a
Configuração fica no rodapé. Os endereços e as concessões não mudaram.

Um seletor global de competência governa todas as telas de Investimentos e
fica registrado na URL; Gastos familiares tem as próprias competências e
filtros, que não mexem no mês da carteira
([spec 082](../.ai/specs/082-family-expenses-ledger.md)). O propósito do produto é percorrer o histórico mês a mês e comparar a
alocação atual com a meta, obtendo a ação correspondente. Após a carga
inicial, o aplicativo é a fonte da verdade; não haverá sincronização
contínua com a planilha.

## Como as áreas se relacionam

Registrado em 2026-11-18 ([spec 119](../.ai/specs/119-areas-audit.md)), a partir das
importações e das consultas do código. Quem muda uma área deve conferir aqui o que
mais depende dela.

| Área e telas | Lê de | Grava em | Concessão |
|---|---|---|---|
| Investimentos: Visão geral, Posições, Posição, Cotações | carteira do usuário (competências, posições, movimentações, rateios, metas), cotações compartilhadas, Selic | carteira (só nos meses abertos); metas pelo modal "Ajustes" da Visão geral | `INVESTMENTS` |
| Investimentos: Projeção | totais das competências e movimentações da carteira (sem transferências) e, com `INCOME` ligada, o balanço do mês em Renda (o aporte) | nada (só leitura; as contas rodam no navegador) | `INVESTMENTS` |
| Previdência | posições do tipo previdência (saldo inicial e aportes, sem transferências) e os holerites de Renda | nada (só leitura) | `PENSION` (não exige `INCOME`: lê os holerites do próprio usuário pelo escopo dele) |
| Renda: Entradas e saídas | meses, holerites, entradas e as horas extras | meses, holerites, entradas, anexos (PDF), o holerite linha a linha (só consulta), horas lançadas e pagas (formulário "Lançar mês") | `INCOME` |
| Renda: Horas extras | horas lançadas, pagamentos, regras, o bruto e as linhas de horas dos holerites | só as regras; o resto entra pelo formulário "Lançar mês", que a linha também abre | `INCOME` |
| Gastos familiares | pessoas, séries e lançamentos | os mesmos | `FAMILY_EXPENSES` |
| Saúde: Remédios | remédios e doses do usuário (o dia é o de São Paulo) | os mesmos | `HEALTH` |
| Saúde: Treinos ([spec 144](../.ai/specs/144-health-training-garmin.md)) | dias e treinos do usuário e, com `DIET` ligada, a caloria planejada das dietas | nada nas telas; quem grava é o `pnpm garmin:sync` (lê o MCP da Garmin no Mac) e a restauração de backup | `TRAINING` |
| Saúde: Recuperação ([spec 147](../.ai/specs/147-health-recovery-and-heart-zones.md)) | sono, HRV, frequência em repouso, Body Battery e estresse do usuário | nada na tela; quem grava é o mesmo `pnpm garmin:sync` e a restauração de backup | `RECOVERY` |
| CLT × PJ | nada no servidor (tabelas de 2026 no código; rascunho no navegador) | nada | `CLT_PJ` |
| Calculadora de dieta | nada no servidor (coeficientes no código; rascunho no navegador, por conta) | nada | `DIET_CALCULATOR` |
| Configuração | todas as áreas da conta, para o backup; conexões do MCP | restauração de backup, conexões do MCP e o botão Sair | cada área conforme a concessão |
| MCP (`/api/mcp`) | Investimentos (com a Projeção), Previdência, Gastos familiares, Renda, Saúde, Dieta, Treinos e Recuperação | as mesmas áreas, menos a Previdência, a Projeção, os Treinos e a Recuperação (só leitura), pela mesma camada `application/` das telas | a da área, conferida em cada chamada |
| Job de cotações (Neon) | os símbolos de todas as carteiras, Banco Central | cotações, CDI, Selic e a reprecificação do mês corrente de cada usuário | fora do app |

Fios que ligam as telas:

- **Atualização ao vivo** ([spec 122](../.ai/specs/122-live-refresh.md)). Cada gravação nas tabelas de dados de um usuário sobe, por
  gatilho no banco (`touch_user_change`), a linha dele em `user_change_marks`; `GET /api/live` devolve o número, e o
  componente `LiveRefresh` (dentro do `AppFrame`, então em toda tela com menu) o consulta a cada 15 s com a aba visível e ao voltar
  o foco, e chama `router.refresh()` quando ele muda, adiando com um diálogo aberto. Pega o MCP, as telas, a restauração de
  backup, os roteiros e o job de cotações. Tabela nova com `user_id` precisa do gatilho (o teste `live-marks` avisa) ou da
  exceção na lista dele. Sem WebSocket: quem grava é outra execução, e avisar o socket pediria um serviço de mensagens.

- **Competência de Investimentos.** As quatro telas compartilham o mês da URL (`?mes=`), a faixa de competências e o cabeçalho com o
  resumo das cotações. O cookie `last-position` leva da Visão geral de volta à posição aberta, na mesma competência.
  Gastos familiares e Renda têm competências próprias e nunca mexem no mês da carteira.
- **Relógio.** O dia e o mês "de hoje" são os de São Paulo em todo o servidor (`src/lib/competence.ts`, `BUSINESS_TIME_ZONE`); os
  campos de data dos formulários usam o relógio do navegador.
- **Dependência de código.** As telas das outras áreas reaproveitam peças de interface que moram em `modules/portfolio/ui`
  (`edit-dialogs`, `edit-toast`, filtros múltiplos) e o formatador `portfolio-format`; `portfolio` e `quotes`
  se importam nos dois sentidos, em boa parte por `quotes/domain/calendar`. Mover essas peças para `src/components/product` e
  `src/lib` está proposto na spec 119, ainda sem decisão.

## Questões ainda em aberto

Resolvidas desde o registro original:

- Regras de correção e auditoria depois da importação inicial: a importação do Excel saiu (spec 047); o aplicativo é a fonte da
  verdade e o backup em JSON, a forma de carregar dados.
- Fontes gratuitas de cotações e prioridade entre provedores: definidas em
  2026-10-02 na [spec 037](../.ai/specs/037-quote-provider-chains.md), com
  cadeias de reserva por grupo de ativo.
- Biblioteca dos gráficos: Recharts.
- Hospedagem: o app na Vercel, o banco e o job das cotações no Neon, anexos no R2
  ([Produção](../.ai/context/production.md)).

Ainda em aberto: as decisões da tabela de [spec 119](../.ai/specs/119-areas-audit.md) (o resumo das
cotações do cabeçalho, as leituras repetidas de Investimentos, módulos compartilhados, pessoas de Gastos
familiares sem tela e colunas sem uso). A conferência das concessões já lê o banco uma vez por pedido de tela.

## Base técnica aprovada

Esta combinação reduz decisões durante a primeira implementação e mantém
as regras financeiras independentes da interface:

- TypeScript em todo o projeto;
- Next.js com App Router;
- Server Components para leituras e Server Actions para mutações da
  interface; Route Handlers somente quando houver um consumidor HTTP ou
  integração externa, ou quando uma operação longa não puder ocupar a fila
  de Server Actions do cliente, como a atualização de cotações
  ([spec 020](../.ai/specs/020-daily-quotes.md));
- PostgreSQL no Docker Compose durante o desenvolvimento;
- ORM tipado com migrações versionadas, com Prisma como primeira opção;
- valores financeiros e percentuais em tipos decimais exatos no banco;
- Tailwind CSS e shadcn/ui para a interface;
- Zod nas fronteiras de entrada e nos dados recebidos dos provedores;
- Playwright para os poucos fluxos completos de maior risco financeiro.

Usar pnpm como gerenciador do projeto. Fixar versões estáveis das
dependências e manter as migrações do banco no Git. A biblioteca de
gráficos será escolhida quando a primeira visão for especificada.

A fundação usa Node.js 24.20.0, Next.js 16, PostgreSQL 18 e Prisma 7.10.
O Prisma 8 disponível durante a criação ainda era uma versão candidata;
por isso, a versão estável 7 foi escolhida e fixada.

## Sequência inicial

1. Fundação técnica e interface-base.
2. Importação auditável do Excel.
3. Atualização mensal manual e cotações sob demanda.
4. Patrimônio, classificações e metas.
5. Rebalanceamento.
6. Previdência.

As specs em `../.ai/specs/` são a fonte do escopo e do estado de cada fatia.
