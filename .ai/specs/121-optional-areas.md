# 121 — Áreas opcionais, ligadas pelo próprio usuário na Configuração

Estado: **implementada e conferida localmente em 2026-12-07, no ar desde 2026-12-07** (as três migrações foram aplicadas no deploy;
[Produção](../context/production.md)). Sensível (modelo de acesso). Plano autorizado pelo usuário na mesma mensagem do pedido ("autorize, já faça isso, ajuste tudo que é impactado antes de seguir para a fase 4 a 6").
Origem: pedido do usuário em 2026-12-07, durante a [spec 120](120-health-medications.md): em vez de o dono do servidor conceder cada
área por e-mail (`pnpm auth:access`, [spec 081](081-module-access-and-area-navigation.md)), cada usuário liga as áreas que quer usar com um
tique na Configuração, e só então elas aparecem no menu e abrem. Vale para todas: Investimentos, Previdência, Gastos familiares,
Recebimentos, Saúde e CLT × PJ.

## Decisões

- **Seção "Áreas" na Configuração**, no alto da página, com um interruptor por área (Investimentos, Previdência, Gastos familiares,
  Recebimentos, Saúde, CLT × PJ), agrupadas como no menu (Finanças, Saúde, Ferramentas). Salva na hora, sem botão; o menu muda no mesmo
  instante. Horas extras acompanha Recebimentos.
- **Armazenamento: `module_grants` continua**, agora como "áreas ligadas pelo usuário". Valores novos no `AppModule`: `INVESTMENTS` e
  `CLT_PJ` (antes eram áreas-base, sem linha). Duas migrações (valor do enum, depois a carga) concedem as duas a todo usuário que já existe:
  **ninguém perde acesso**, e as concessões que já existem ficam como estão.
- **Conta nova** nasce com Investimentos e CLT × PJ ligados (o que antes era a base) e o resto desligado; o gancho de criação de usuário
  (`databaseHooks.user.create.after`) grava as duas linhas, também para as contas criadas por `pnpm auth:user`. Sem nenhuma área ligada,
  `/` leva à Configuração.
- **Desligar não apaga dados.** A área some do menu e responde 404 (páginas, rotas, ações, backup e MCP); os dados ficam guardados e
  voltam ao religar. Previdência é tela de Investimentos: o interruptor dela fica desabilitado, com a explicação, enquanto Investimentos
  está desligado.
- **O servidor continua conferindo tudo**, agora também em Investimentos: `getPortfolioDb()` (confere `INVESTMENTS`) substitui `getUserDb()`
  nos módulos de carteira, cotações do usuário e backup; as páginas, as rotas `/api/backup` e `/api/quotes/*` e o MCP
  (`AREA_MODULES.investimentos` e `mercado`) exigem a concessão; as ações devolvem "Esta área não está disponível para a sua conta".
- **Quem escreve:** só o próprio usuário, por uma Server Action com sessão (`setAreaEnabledAction`), nunca a partir de um id vindo do
  navegador. `ModuleGrant` segue fora do MCP: o Claude não liga nem desliga áreas.
- **Mudança de natureza do controle, dita com franqueza:** as concessões deixam de ser uma barreira administrada pelo dono do servidor.
  Quem consegue entrar (a lista `AUTH_ALLOWED_EMAILS` continua mandando no cadastro) liga qualquer área **para os próprios dados**, que
  seguem isolados por usuário (`user_id`, chaves compostas e o cliente com escopo). Efeito de custo: Recebimentos usa o Gemini pago na leitura
  de holerite; o limite diário por usuário (`AI_DAILY_LIMIT`) continua valendo, e quem não deve ter acesso não deve estar na lista de e-mails.
- `pnpm auth:access` continua para papéis (`admin`) e suporte; os módulos `investimentos`, `clt-pj` e `saude` entram no roteiro.

## Fora do escopo

Convites, papel de administrador que liga área para outro usuário, histórico de quem ligou o quê, mudar a lista de e-mails.

## Plano

1. Modelo: `AppModule` com `INVESTMENTS` e `CLT_PJ`; migrações do enum e da carga; padrão da conta nova.
2. Domínio: `areas.ts` com concessão em todas as áreas, o catálogo das opções da Configuração e o destino de `/` sem Investimentos.
3. Servidor: `getPortfolioDb`, guarda nas páginas e rotas de Investimentos e do CLT × PJ, mensagens das ações, MCP, backup.
4. Ação e seção "Áreas" da Configuração.
5. Testes (os que criam usuários passam a conceder Investimentos), revisão em voltas e documentos.

## Verificação

Feita em 2026-12-07 (schema `teste`, servidor `saude-teste`; nada nos dados reais):

- `pnpm check` limpo; `pnpm build` passa (em pasta de build própria); o pacote do job do Neon não importa o cliente conferido
  (`assertModuleAccess` e `getPortfolioDb` ficam fora dele).
- 372 testes unitários (`tests/unit/areas.test.ts` cobre: sem áreas, Previdência que depende de Investimentos, `homeHref` e o catálogo da
  Configuração; `full-backup-format.test.ts`: Investimentos só entra no backup com a concessão).
- Integração, todos os 19 arquivos aprovados, sem pulados. Novo `tests/integration/area-toggle.test.ts` (conta nova nasce com as duas áreas, ligar e
  desligar valem na chamada seguinte e são do próprio usuário, desligar Investimentos e Gastos familiares não apaga dados). Os arquivos que usam a
  carteira (`investments-review`, `mcp`, `mcp-write`, `month-lock-order`, `ticker-position-save`, `usd-transactions`, `family-expenses`) passaram a
  ligar Investimentos nas contas de teste; o MCP agora responde "Esta área não está ligada para este usuário" em vez de erro interno.
- E2E novo `tests/e2e/area-toggle.spec.ts` (4 cenários em Chrome, Android e iPhone/WebKit): conta nova só com as duas áreas e 404 nas demais,
  ligar e desligar Remédios com o menu e a página, a escolha vale depois de recarregar e a Previdência depende de Investimentos, `/` leva à
  primeira área ligada e, sem nenhuma, à Configuração. Também passaram `health.spec` (30 execuções), `home`, `area-navigation`, `nav-trail`,
  `clt-pj`, `pension`, `backup` e `mcp-connect` (um `ECONNRESET` de compilação a frio, repetido com sucesso).
- Capturas da Configuração conferidas no computador (1360 px) e no iPhone 15.

**Revisão independente (2026-12-07, subagente somente leitura, no lugar do Codex, que não estava disponível).** Achados e o que foi feito:

- *Importante, corrigido:* o topo da Configuração com Investimentos desligado consultava `/api/quotes/open-check` (agora 404) e mostrava um aviso de erro de
  cotações; `AppShell` deixa de montar o indicador sem a área. Visto no navegador interno do app e no Chrome, com a área desligada.
- *Importante, corrigido:* a primeira etapa das ferramentas do MCP que apagam em Investimentos (`remover_posicao`, `liquidar_posicao`, `apagar_movimentacao`,
  `definir_mes_aberto`) lia a carteira sem conferir a área; agora confere (`ensureInvestmentsOn`) e há teste com a área desligada. A mensagem do erro de acesso diz
  que a área "não está ligada para este usuário (liga-se na Configuração)".
- *Importante, corrigido* (spec 122): `LiveRefresh` desligava a si mesmo para sempre num 401; agora só pausa as consultas por tempo e volta com o foco, a visibilidade ou
  uma nova montagem.
- *Importante, **aceito pelo usuário em 2026-12-07** (a publicação na `main` fica para depois; por ora o trabalho fica só na `dev`):* as migrações rodam no build da Vercel, e o build antigo, que continua no ar até o
  novo ser promovido, não conhece os valores `INVESTMENTS` e `CLT_PJ` do enum: o Prisma recusa ler uma concessão com valor desconhecido. Entre o fim da migração
  `area_toggle_defaults` e a promoção do novo build (1 a 3 minutos) as páginas e o MCP falham para quem tem essas linhas, e **voltar para o build anterior depois disso
  também falha**. Alternativa avaliada e não adotada agora: carga das linhas depois do deploy, por um passo manual (os usuários ficariam sem áreas por alguns minutos,
  sem erro). Para desfazer: `DELETE FROM module_grants WHERE module IN ('INVESTMENTS','CLT_PJ')` antes de voltar o build. Uma conta criada pelo build antigo nessa janela
  não recebe as duas áreas (liga na Configuração).
- *Menores, corrigidos:* as chaves da Configuração e as áreas marcadas no backup passam a seguir as áreas ligadas (o servidor as manda de novo); o `catch` que engolia
  qualquer erro virou `getPortfolioDbIfOn` (só a falta da concessão vira nulo); o gancho de cadastro não falha mais o cadastro se a gravação das áreas falhar; a função
  do gatilho da marca (spec 122) ganhou o `search_path` do schema onde foi criada (migração `live_change_marks_search_path`).
- *Menores, não alterados:* a Previdência ainda mostra os holerites mesmo com Recebimentos desligado (já era assim: a spec 089 não exige `INCOME`); o histórico de
  importações aparece mesmo com todas as áreas desligadas (é do usuário, não de uma área); `LiveRefresh` só adia com diálogo aberto (os rascunhos das telas vivem em estado
  que sobrevive à atualização).

**Não verificado:** produção (ver o item da janela de deploy acima); o fluxo de criar conta pela tela de cadastro com um e-mail da lista (o gancho foi conferido pela conta criada por `pnpm auth:user`
nos e2e).
