# 142 — Estudo: arquitetura em camadas, portas para dependências externas e regras fora do banco

Estado: **aprovado em 2026-12-16** como o padrão de todo código novo e das áreas migradas ("a mesma implementação para
tudo"). F0 e F1 implementadas na `dev` local (com a [spec 141](141-automatic-month-close.md)); F3 preparada (workflow),
falta o usuário cadastrar os segredos no GitHub e publicar. Convenções em
[Padrão de camadas](../../docs/architecture.md#padrão-de-camadas-spec-142-desde-2026-12-16).
Origem: pedido do usuário em 2026-12-16: trazer para o Prumo o padrão do repositório dele
`FernandoHN99/node-nest-forum-api` (classes, SOLID, Clean Architecture, interfaces para toda dependência externa),
deixar as regras de negócio no back-end e não no banco, para poder trocar de provedor (Neon → Supabase, Postgres na
AWS) e talvez rodar os jobs no GitHub.

## O padrão do fórum (fatos observados, leitura do repositório em 2026-12-16)

- **Camadas**: `src/core` (Entity, AggregateRoot, UniqueEntityID, ValueObject, WatchedList, `Either`, erros, eventos
  de domínio), `src/domain/<contexto>/enterprise` (entidades e eventos), `src/domain/<contexto>/application` (casos
  de uso e **portas**: repositórios, `Uploader`, `Encrypter`, `HashGenerator`), `src/infra` (Nest, Prisma, Redis, R2,
  HTTP).
- **Portas como classes abstratas** (`export abstract class QuestionsRepository`), que no Nest servem de token de
  injeção; `database.module.ts` liga cada uma ao adaptador Prisma (`provide`/`useClass`). Mappers
  `toDomain`/`toPrisma` isolam o modelo do Prisma.
- **Casos de uso** em classes com `execute()`, dependências pelo construtor, retorno `Either<Erro, Resultado>`; o
  controlador valida a entrada com Zod e traduz `left` para HTTP.
- **Entidades** com `create()` estático, getters e setters que guardam invariantes (`touch()`, slug, eventos).
- **Testes**: unitários dos casos de uso com repositórios em memória (`test/repositories`) e fábricas
  (`test/factories`); e2e com schema aleatório no Postgres.

## O Prumo hoje (fatos observados)

- Next.js 16 com server actions, Prisma 7 com o adaptador `pg`. **Nenhum SDK do Neon no código do app**: o banco é
  Postgres comum, lido por `DATABASE_URL`.
- 14 módulos em `src/modules/<área>/{domain,application,infrastructure,ui}`. `domain` já tem funções puras; a
  `application` mistura regra e Prisma (ex.: `month-editing.ts`, 1,7 mil linhas, com `transaction.position…` no meio da
  regra). Só `quotes` e `documents` têm `infrastructure` (provedores de cotação, R2, IA).
- Isolamento por usuário: cliente Prisma estendido que acrescenta `user_id` (`src/lib/user-db.ts`, `SCOPED_USER`), mais
  chaves estrangeiras compostas com o usuário.
- **Lógica no banco**:
  - um gatilho, `touch_user_change`, em toda tabela com `user_id` (14 `CREATE TRIGGER`, mais o laço da migração
    `live_change_marks`): sobe a marca que atualiza as telas abertas ([spec 122](122-live-refresh.md));
  - 59 `CHECK` (valores positivos, dia 1 do mês, faixas de horas), quase todos repetidos por validação no código;
  - nenhuma RLS nem política.
- **SQL próprio do Postgres**: 38 chamadas `$executeRaw`/`$queryRaw` (`UNNEST`, `ON CONFLICT`, `date_trunc`) e
  bloqueios consultivos (`pg_advisory_xact_lock`) em 10 arquivos.
- **Jobs**: a função `quotesync` e o gatilho de hora em hora no **Neon Functions** (`jobs/neon`). Já existe
  `.github/workflows/quote-sync.yml`, que roda `pnpm quotes:sync`, com o `schedule` comentado.
- Outros serviços: Vercel (hospedagem), R2, Resend, Gemini, better-auth e os provedores de cotação.

## Análise

1. **Trocar de Postgres (Neon → Supabase, RDS) já é barato.** Exige `pg_dump`/restauração e uma `DATABASE_URL`
   nova. Gatilhos, `CHECK`, `UNNEST` e bloqueios consultivos são do Postgres, não do Neon, e vão junto. O único
   acoplamento real ao Neon é o **host do job**. Interfaces de repositório não mudam isso; elas servem para outra coisa
   (testar sem banco, isolar a regra, trocar de motor de banco).
2. **Tirar os `CHECK` do banco não dá portabilidade**: `CHECK` é SQL padrão em qualquer banco relacional. Proposta:
   a regra fica no domínio (entidade ou caso de uso), como fonte única e testável, e o `CHECK` continua como rede de
   segurança. Removê-lo só expõe o banco a gravações por SQL direto, backup ou MCP.
3. **O gatilho `touch_user_change` pode ir para o código**: ou uma extensão do cliente Prisma que sobe a marca depois
   de cada gravação do usuário, ou um passo explícito no fim de cada caso de uso. Custo: `$executeRaw` e exclusões em
   cascata passam por fora. O job de cotações, por exemplo, reprecifica por SQL, e a tela precisaria de uma chamada
   explícita. Vale fazer só junto da camada de repositórios, que passa a ser o único caminho de escrita.
4. **Adotar o padrão do fórum faz sentido, por partes.** O ganho maior está onde há regra e infraestrutura
   misturadas: carteira (virada, fechamento, edição), cotações (job) e Renda. Diferenças do fórum que o Prumo precisa
   considerar:
   - não há Nest: a injeção seria uma **raiz de composição** simples (funções-fábrica por módulo, ex.:
     `makeCloseMonthUseCase()`), sem dependência nova;
   - a portabilidade de motor de banco exige trocar os bloqueios consultivos por uma porta de bloqueio
     (`MonthLock`) e as 38 consultas em SQL próprio por métodos de repositório;
   - transações: as portas precisam de uma **unidade de trabalho** (`UnitOfWork.run(fn)`), porque quase toda escrita
     do Prumo trava meses e grava várias tabelas juntas;
   - dinheiro em `Prisma.Decimal` no domínio: trocar por um tipo próprio (`Money`, sobre `decimal.js`), para o
     domínio não importar o Prisma.
5. **Job no GitHub Actions**: tira o Neon Functions, o último acoplamento ao Neon. O cron do GitHub atrasa minutos e
   pode pular execuções em horário de pico; como o job é idempotente e a [spec 141](141-automatic-month-close.md)
   fecha "na primeira execução depois da meia-noite", isso é aceitável. Alternativa: Vercel Cron, no mesmo provedor
   do app.

## Proposta (fases, cada uma numa spec pequena)

- **F0 — Base** (`src/core`): `Either`, `UseCaseError`, `UnitOfWork`, `Clock`, e as convenções em
  `docs/architecture.md`. **Feita.** `Money` ficou para a F4: o piloto não faz conta de dinheiro no domínio.
- **F1 — Piloto: fechamento e criação automáticos (spec 141)** no padrão novo (**feita**): caso de uso `CloseFinishedMonths`,
  portas `PortfolioMonthsRepository`, `DailyQuotesRepository`, `IncomeCalculator`, `MonthLock`; adaptadores Prisma;
  testes com repositórios em memória. É código novo, usado pelo job (sem sessão) e pelo app; por isso mostra o
  ganho das portas logo de saída.
- **F2 — Cotações** (**feita em 2026-12-16**): o job é o caso de uso `SyncQuotesUseCase`
  (`quotes/application/use-cases/sync-quotes.ts`) sobre as portas `QuoteRunsRepository`, `QuoteProvider`,
  `SymbolHistories` e `QuoteJobSteps` (virada, desfazer, Selic e CDI); adaptadores em
  `quotes/infrastructure/prisma/prisma-quote-sync.ts` com o mesmo SQL de antes; fábrica em `quotes/composition/`.
  `completeResults` e `runStatus` foram para o domínio. `syncQuotes()` manteve a assinatura (roteiro, Neon, Actions).
  Antes da mudança, um teste de caracterização no banco (`tests/integration/quote-sync-job.test.ts`) fixou o efeito do
  job (cotação do dia e do mês, reprecificação, cotação à mão apagada, falha com nova tentativa, execução ocupada) e
  passou igual depois; 7 testes unitários do caso de uso com portas em memória. `pnpm quotes:sync` real no schema
  `teste`: 10 cotações, COMPLETED. Os provedores de cada fonte (`quotes/infrastructure/*.ts`) continuam atrás de
  `fetchCurrentQuotes`; uma porta por fonte fica para quando uma delas mudar.
- **F3 — Job fora do Neon** (GitHub Actions, decisão de 2026-12-16): workflow com `17 * * * *` e cache de
  `node_modules` e do cliente do Prisma (**preparado**). Falta: o usuário cadastrar os segredos no repositório (nenhum
  existe hoje), publicar na `main`, uma semana em paralelo com o Neon e desligar o gatilho `quotes-hourly`.
- **F4 — Carteira** (**feita em 2026-12-16**, a edição das competências): `month-editing.ts` virou casos de uso em
  `portfolio/application/use-cases/month-editing/` (incluir, editar e remover posição, cotação à mão, clonar, abrir e
  fechar, desfazer), com o serviço comum `MonthEditor` (trava, mês aberto, fotografia e desfazer) e os ajudantes do
  rendimento automático. Portas em `application/ports/month-editing.ts`; adaptadores em
  `infrastructure/prisma/prisma-month-editing.ts` (fotografia, restauração e limpeza do desfazer iguais às de antes);
  fábrica em `composition/month-editing.ts`. Regras puras de entrada (rateio, nomes, datas, `MonthEditError`) em
  `domain/month-edit-rules.ts`; taxas em `domain/rate-input.ts`; `Decimal` em `src/core/decimal.ts`. As funções de
  `month-editing.ts` mantêm os nomes e os erros para a tela, o MCP e as movimentações. Verificação: teste de
  caracterização pela tela (com desfazer) antes e depois, 10 testes unitários com portas em memória, 212 de
  integração e os e2e de edição da carteira (112 passaram no computador e no celular).
- **F4b — Movimentações, ativos e metas** (**feita em 2026-12-16**): registrar, corrigir, apagar e liquidar viraram casos de
  uso (`use-cases/movements/`) sobre o `MonthEditor`, com as regras puras em `domain/movement-rules.ts` e a porta
  `MovementsRepository`; a ponte `withUndo` saiu. Os atributos do ativo viraram a decisão pura `planAssetAttributes`
  (`domain/asset-attributes.ts`) mais os passos de gravar e restaurar pelo catálogo. As metas viraram
  `domain/target-plan-rules.ts`, a porta `TargetPlansRepository` e os casos de uso de salvar e criar o padrão. As
  entradas (`position-transactions.ts`, `asset-attributes.ts`, `target-plan-editing.ts`) mantêm nomes e erros.
  Verificação: caracterização pela tela antes e depois (`movements-flow.test.ts`), unitários das regras e das metas,
  integração inteira (215) e e2e das telas (84 passaram; a falha de `overview-adjustments` é a de dados já conhecida,
  início do período em jun/23 na conta congelada).
  **Fica para depois:** as leituras das telas (`get-*.ts`), que só consultam.
- **F5 — Demais áreas** (**feita em 2026-12-16**): as gravações de Saúde, Gastos familiares, Dieta (com o cadastro de
  alimentos) e Renda (mês, holerites, entradas, anexos, transcrição, horas pagas e horas extras) viraram casos de uso
  sobre portas (`<área>/application/ports`, `use-cases`, `infrastructure/prisma`, `composition`), com as regras puras
  em `domain/*-rules.ts` e o erro de cada área (`HealthEditError`, `FamilyEditError`, `DietEditError`,
  `IncomeEditError`) no domínio, reexportado de onde já era importado. O desfazer em memória virou uma porta por área
  com um adaptador comum (`src/lib/memory-undo-store.ts`); o armazenamento de arquivos da Dieta e a remoção dos anexos
  de Renda entram pela fábrica. As entradas (`*-editing.ts`, `diet-foods.ts`, `payslip-hours.ts`,
  `payslip-statements.ts`) mantêm nomes, assinaturas e erros. Verificação: os testes de integração de cada área (que já
  cobriam todas as gravações) antes e depois, testes unitários das regras e dos casos de uso da Saúde, integração
  inteira (215) e e2e de Gastos, Saúde, Renda e Horas extras (50 passaram).
  **Decisão do agente (2026-12-16):** ficam como adaptadores, fora do padrão de casos de uso, o que é borda de entrada
  e saída sem regra de negócio a isolar: os backups de cada área (serialização), o OAuth do MCP (protocolo), as
  concessões de área e a leitura das telas (`get-*.ts`, só consultas). Mudam para o padrão quando ganharem regra.
- **F7 — Domínio orientado a objeto** (**feita em 2026-12-21**, pedido do usuário: "deixar os pontos de acordo com o que
  eu havia mandado como referência", já pensando nas notificações por e-mail). Trouxe do `node-nest-forum-api` o que a
  F0 a F5 tinham deixado de fora:
  - **Núcleo** (`src/core/entities`, `src/core/events`): `UniqueEntityId`, `Entity`, `AggregateRoot`, `WatchedList` e
    eventos de domínio (`DomainEvent`, `DomainEvents`, `EventHandler`). Diferença da referência: o agregado guarda os
    eventos, o **repositório** o marca ao gravá-lo e a unidade de trabalho publica depois do commit
    (`runWithDomainEvents`) ou descarta no rollback; quem reage não segura a transação nem a desfaz. A inscrição é pela
    classe do evento (o nome da classe muda no build minificado).
  - **Investimentos:** `PortfolioMonth` virou agregado, com o dono e as posições numa lista observada
    (`MonthPositionList` de `MonthPosition`, a mesma conta e ativo é a mesma posição). `openNext` abre o mês seguinte
    com as regras de cópia (zeradas ficam, o fechamento vira a base, rendimento automático recomeça no dia 1, só a
    cotação do histórico reprecifica), agora num lugar só para a virada automática e a clonagem manual; o repositório
    grava só a diferença da lista. As cotações do mês novo saíram para `quotes.carryInto`. `close(at, by)` registra
    `MonthClosedEvent` (pelo job ou pelo usuário, na tela).
  - **Notificações** (`src/modules/notifications`): o assinante `OnMonthClosed` chama `SendNotificationUseCase` quando o
    job fecha um mês (o fechamento feito pelo usuário não notifica). A porta `Notifier` hoje tem só o `LogNotifier`, uma
    linha no log com o assunto (sem destinatário, porque o log do Actions é público); o e-mail entra como outro
    adaptador na composição (`registerNotificationSubscribers`).
  - **Renda e Horas extras:** as portas passaram a receber e devolver agregados (`IncomeMonth` com `Payslip` e
    `IncomeEntry`; `OvertimeMonth` com `OvertimePayment`), no formato do domínio (competência, data ISO, centavos,
    centésimos de hora); os mappers do Prisma traduzem. O caso de uso das horas extras não importa mais de
    `application/overtime-data.ts`. A limpeza do holerite transcrito virou `cleanStatement`, no domínio.
  - Testes: unitários do núcleo, dos três agregados, do evento e da notificação, com repositórios em memória
    (`tests/support/in-memory/overtime.ts`, mais os da carteira atualizados); integração inteira igual à base (212
    passaram, os mesmos 4 pulados).
  - Fica de fora: os pagamentos das horas extras continuam trocados inteiros (a troca de holerite entre dois pagamentos
    esbarraria na unicidade com gravação por diferença); a edição de posições e as movimentações seguem nos casos de
    uso da F4, sem passar pelo agregado.
- **F6 — Marca de mudança no código** (item 3), quando toda escrita passar pelos repositórios.

O que fica no banco, por decisão proposta: chaves, chaves estrangeiras (inclusive as compostas por usuário),
unicidade e os `CHECK` como rede de segurança.

## Decisões do usuário (2026-12-16)

- Q1. Os `CHECK` **ficam** no banco como rede de segurança; a regra também vive no domínio.
- Q2. Injeção por **funções-fábrica simples**, sem Nest nem biblioteca de injeção.
- Q3. A [spec 141](141-automatic-month-close.md) é o **piloto** (F1).
- Q5. A portabilidade é **só entre Postgres** (Neon, Supabase, RDS), e é preparo para o futuro, sem migração
  planejada. Os bloqueios consultivos e o SQL próprio do Postgres podem ficar, dentro dos adaptadores; a F6 fica
  opcional.

## Questão resolvida

- Q4. Host do job: **GitHub Actions** (decidido em 2026-12-16; cota de 2.000 minutos, otimizar com cache). Proposta original: **GitHub Actions** (o workflow já existe; o job sai na mesma versão do app a
  cada push, sem a republicação à parte que já ficou para trás no Neon; o usuário já conhece). Conferir antes o plano
  do GitHub e se o repositório é privado (minutos do Actions), e usar um minuto quebrado no cron (ex.: `17 * * * *`)
  para fugir da fila do minuto 0. A Vercel Cron no plano Hobby tem limite de frequência (a confirmar na documentação);
  o Neon Functions funciona, mas tem deploy separado pela CLI com login no navegador.
