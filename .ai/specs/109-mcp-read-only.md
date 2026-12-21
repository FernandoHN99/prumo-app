# 109 — MCP somente leitura do aplicativo (conectar o Claude aos dados)

Estado: implementada e conferida localmente em 2026-11-09 (`dev`), sem commit e sem publicação. Falta o usuário
reiniciar o `pnpm dev`, conectar de verdade (ver Pendências) e aprovar a ida para a produção.
Continuação: a [spec 111](111-mcp-write.md) acrescentou o escopo `escrita` (opt-in na tela `/autorizar`) e as ferramentas
de gravação; o que esta spec diz de "escopo único `leitura`" e "nenhuma ferramenta escreve" vale para as conexões de
leitura e como registro do que foi feito aqui.
Origem: pedido do usuário em 2026-11-09: "fazer um MCP dentro da minha aplicação [...] com acesso a toda a
minha aplicação, todas as tabelas, somente leitura, [...] eu dou o comando de conexão ao MCP, ele me leva à
tela da aplicação, eu dou um autorizar. Bem padrão. [...] deve funcionar tanto em dev quanto para produção."
Objetivo: o usuário conversa com o Claude (Claude Code e, depois, claude.ai) e o Claude lê os dados atuais do
app para decidirem juntos, mês a mês, sem pagar API: o uso entra no plano Claude Pro do usuário.

## Fatos observados

- O login é o Better Auth 1.7.7 com cookie de sessão; não há token de API. O `proxy.ts` responde 401 a toda
  `/api/*` sem o cookie e leva as páginas a `/entrar?para=...` (o `para` só aceita endereços do app).
- O plugin oficial de OAuth do Better Auth (`@better-auth/oauth-provider`) exige `better-auth ^1.7.18`; o app
  está na 1.7.7 e mexer na versão do login para esta tarefa não compensa. O núcleo 1.7.7 não traz plugin
  `mcp`/`oidc-provider`.
- O isolamento por usuário é do código: o cliente com escopo (`src/lib/user-db.ts`) acrescenta `userId` às
  tabelas da carteira e `runAsUser(userId, fn)` define o usuário fora de um pedido do navegador; as áreas
  pessoais conferem a concessão (`assertModuleAccess`, `module_grants`). Quem consulta o banco direto (Neon
  MCP) ignora as duas coisas.
- Os cálculos das telas (`getOverviewData`, `getAllocationOverview`, ...) leem pelo `getUserDb()`, que
  respeita `runAsUser`: dá para reaproveitá-los na ferramenta sem reescrever regra.
- `getPrismaClient()._runtimeDataModel` traz modelos, campos, tipos e `dbName` de cada tabela (API interna do
  Prisma; um teste confere o formato).
- Clientes MCP do Claude: o Claude Code usa `http://localhost:<porta>/callback` (porta variável) e registro
  dinâmico de cliente (RFC 7591); o claude.ai usa `https://claude.ai/api/mcp/auth_callback` (e `claude.com`).

## Decisões

- **Protocolo**: MCP "Streamable HTTP" sem estado, em `POST /api/mcp`, resposta sempre JSON (sem SSE), escrito à
  mão (initialize, ping, tools/list, tools/call, notificações com 202; `GET` e `DELETE` respondem 405). Sem o
  SDK oficial: ele puxa dezenas de dependências para uma rota de 200 linhas. Versão do protocolo: negocia
  2025-06-18, 2025-03-26 e 2024-11-05.
- **Autorização (OAuth 2.1, como o MCP pede)**: código de autorização + PKCE **S256 obrigatório**, clientes
  públicos (sem segredo), parâmetro `resource` (RFC 8707) ligando o token ao endereço do MCP. Endpoints:
  - `/.well-known/oauth-protected-resource[/api/mcp]` (RFC 9728) e `/.well-known/oauth-authorization-server`
    (RFC 8414), com CORS aberto (só metadados);
  - `POST /api/oauth/register` (RFC 7591), `GET /autorizar` (tela de consentimento, exige o login do app),
    `POST /api/oauth/token` (`authorization_code` e `refresh_token`) e `POST /api/oauth/revoke` (RFC 7009).
  - Sem token válido, `/api/mcp` responde 401 com `WWW-Authenticate: Bearer resource_metadata="..."`.
- **Registro dinâmico restrito**: só aceita `redirect_uris` do `claude.ai`/`claude.com` (`/api/mcp/auth_callback`)
  e de loopback (`localhost`, `127.0.0.1`, `[::1]`, qualquer porta e caminho, `http`), mais as de
  `MCP_EXTRA_REDIRECT_URIS` (vírgulas). Comparação exata na autorização (a porta do loopback pode variar na
  comparação, como a RFC 8252 permite). Um registro igual a um existente (mesmo nome e mesmas URIs) devolve o
  mesmo `client_id`; no máximo 20 clientes novos por hora. Sem isso, um cliente criado por qualquer pessoa
  poderia mostrar na tela de consentimento um nome enganoso e mandar o código para outro endereço.
- **Tokens opacos, guardados só como hash SHA-256**: acesso vale 1 hora; renovação vale 30 dias e **gira a cada
  uso**. Cada conexão lembra as 200 renovações mais recentes já trocadas (`used_refresh_token_hashes`):
  reapresentar **qualquer uma** revoga a conexão inteira (sinal de roubo), e duas renovações simultâneas com o
  mesmo token também (a que perde derruba a do vencedor). O custo é que uma repetição legítima depois de uma
  resposta perdida pede nova autorização. Código de autorização:
  uso único, 5 minutos, ligado ao cliente, à URI, ao `resource` e ao desafio PKCE.
- **Escopo único `leitura`**. Nenhuma ferramenta escreve; o servidor só chama `findMany`, `count`, `aggregate`,
  `groupBy` e as leituras dos cálculos do app.
- **O dono é a conta que clicou em "Autorizar"**. Cada chamada roda como esse usuário (`runAsUser`), com o
  cliente com escopo e as concessões por área conferidas no servidor a cada chamada (revogar uma concessão
  vale na hora). O Claude vê só os dados dessa conta e das áreas que ela tem.
- **Quais tabelas** (pedido: "todas"): todas as do usuário nas áreas dele, com três exceções deliberadas:
  1. **credenciais e login**: `users`, `sessions`, `auth_accounts` (senha), `verifications`, `rate_limits`,
     as tabelas do próprio MCP e as concessões (`module_grants`, `role_grants`; as áreas do usuário vão no
     resultado de `listar_tabelas`);
  2. **conteúdo de arquivo**: `income_documents` entra sem `storage`, `storageKey` e `sha256`; o PDF nunca sai;
  3. **dados de outros usuários**: as cotações (`market_quotes`, `daily_quotes`) só dos símbolos dos ativos do
     usuário e do dólar, como no backup; sem `quote_symbols`, `quote_refresh_*` (operacionais, de todos). Os
     indexadores públicos (`rate_observations`, `rate_coverage`, `reference_rates`, `reference_rate_points`)
     entram inteiros.
  Um teste obriga cada modelo do Prisma a estar exposto ou excluído de propósito: modelo novo sem decisão
  quebra o teste.
- **Ferramentas** (nomes sem acento, descrições em português):
  - `listar_tabelas`: áreas do usuário, e por tabela: área, descrição, colunas (nome, tipo, anulável) e total
    de linhas. É o mapa que o Claude lê primeiro.
  - `consultar_tabela`: `tabela`, `colunas?`, `filtros?` (`igual`, `diferente`, `maior`, `maior_igual`,
    `menor`, `menor_igual`, `em`, `contem`, `nulo`, `nao_nulo`), `ordem?`, `limite` (padrão 50, máximo 200),
    `deslocamento?`. Só colunas da própria tabela (sem relações). Dinheiro e datas voltam como texto
    (decimais, BigInt e ISO 8601), sem perder precisão. Colunas obrigatórias não aceitam `nulo`/`nao_nulo`
    (o Prisma recusa; a resposta explica, sem vazar a consulta).
  - `agregar_tabela`: `tabela`, `agrupar_por?`, `metricas` (`contagem`, `soma`, `media`, `minimo`, `maximo`),
    `filtros?`, `limite?`.
  - `visao_geral_investimentos` (`mes?` no formato `YYYY-MM`) e `alocacao_vs_metas` (`mes?`): o mesmo cálculo
    da Visão Geral e da alocação das telas, para o Claude citar o número que o usuário vê.
  - Resposta de cada ferramenta limitada a ~200 KB; ao passar, vem cortada com o aviso e como continuar.
- **Instruções do servidor** (`instructions` do `initialize`): o que cada área guarda, que dinheiro é decimal em
  reais, que posições pertencem a um mês (competência) e que a leitura é a do próprio usuário.
- **Tela de consentimento** `/autorizar`: nome do cliente, "Somente leitura", o que o Claude poderá ler (as
  áreas da conta), o que não poderá (alterar, ver senhas, baixar PDFs), a conta que está autorizando e dois
  botões. Fica sob o login do app (o `proxy.ts` leva a `/entrar?para=/autorizar?...`). Cabeçalho
  anti-enquadramento (`frame-ancestors 'none'`). Cliente, URI ou desafio inválidos: página de erro, sem
  redirecionar para a URI.
- **Gerência em Configuração** (painel "Conexões com o Claude"): o endereço do MCP e os comandos de conexão
  (dev e produção, pela origem atual), a lista de conexões (cliente, criada em, último uso) e "Desconectar"
  (revoga na hora).
- **Trocar a senha desconecta o Claude**: `onPasswordReset` revoga todas as conexões da conta, como já
  encerra as sessões (spec 106). Os tokens do MCP não são sessões e, sem isso, sobreviveriam à troca.
- **Consentimento sob phishing**: a tela diz "autorize só se foi você quem pediu agora" e mostra o host de
  retorno. O OAuth aberto (registro dinâmico) não distingue o claude.ai do dono do app do de outra pessoa que
  mande o link; por isso o aviso, o cliente só de leitura e a revogação em um clique.
- **Auditoria**: uma linha de log por chamada (`mcp`, conexão, ferramenta, tabela, linhas, ms), sem valores.
- **Dev e produção**: o mesmo código. A origem do servidor vem do host do pedido, aceito só se estiver em
  `allowedHosts()` (localhost:3000 no dev; o domínio da Vercel na produção). Publicar na produção (commit,
  `main`, migração) depende de aprovação do usuário.
- **Modelo de dados** (duas migrações, `mcp_oauth` e `mcp_refresh_history`): três tabelas novas (`mcp_clients`, `mcp_connections`, `mcp_authorization_codes`),
  ligadas ao usuário com `ON DELETE CASCADE`. São de acesso e sessão como `sessions`: **fora do backup**
  ([docs/backup-format.md](../../docs/backup-format.md)); o formato e a versão do backup não mudam.

## Fora do escopo

- Qualquer escrita pelo MCP (lançar mês, editar posição, ...). Seria outra spec, com confirmação explícita.
- Ler PDFs/anexos; o texto bruto dos holerites; importar dados do Claude de volta.
- Visão de outros usuários (admin não lê dados pessoais de outro, spec 081).
- Limite de taxa por conexão (a leitura é do próprio dono, de baixo risco); revisar se a produção mostrar abuso.
- Contas com várias conexões simultâneas de dispositivos diferentes é suportado; "sair de todos" fica para
  depois.

## Plano

1. Regras puras com testes antes do código (`src/modules/mcp/domain/`): PKCE, allowlist de redirect, hash e
   emissão de token, JSON-RPC, validação das consultas.
2. Migração e modelos Prisma; `pnpm db:generate`.
3. Aplicação OAuth (`src/modules/mcp/application/oauth.ts`): registrar cliente, emitir código, trocar,
   renovar com rotação, revogar, autenticar o portador.
4. Rotas: metadados, registro, token, revogação, `/api/mcp`; `proxy.ts` deixa passar o que tem autorização
   própria (`.well-known`, `api/oauth`, `api/mcp`).
5. Registro de tabelas e ferramentas (`catalog.ts`, `tools.ts`) sobre o cliente com escopo e `runAsUser`.
6. Página `/autorizar` (ação do servidor) e painel em Configuração.
7. Integração no schema de teste (isolamento entre usuários, concessões, rotação e reuso, revogação) e e2e do
   fluxo inteiro no navegador com o cliente fingindo ser o Claude Code.
8. `.env.example`, estado atual, índice de specs, `docs/` e revisão independente (Codex), por mexer em acesso.

## Critérios de aceite

- `claude mcp add --transport http portfolio http://localhost:3000/api/mcp` + autenticação mostram a tela de
  consentimento do app; "Autorizar" devolve o Claude conectado; as ferramentas respondem com os dados do dono.
- Sem token, token vencido, revogado, de outro `resource` ou renovação reusada: 401, sem dados.
- Usuário sem a concessão de uma área não vê as tabelas dela, nem pelo nome direto.
- Nenhuma ferramenta altera uma linha; nenhuma devolve senha, token, sessão, `storageKey` ou dados de outro
  usuário.

## Riscos aceitos

- O registro de clientes é aberto e limitado a 20 novos por hora no total: alguém pode esgotar o limite e impedir
  um registro novo por até uma hora (nada é exposto). Clientes repetidos (mesmo nome e URIs) não contam.
- Sem limite de taxa por conexão nas chamadas de leitura; quem tem o token já lê os dados do dono.
- `_runtimeDataModel` é API interna do Prisma: o teste `mcp-catalog-query` quebra se o formato mudar.
- O Preview da Vercel usa o banco da produção sem migrar: um deploy de outra branch com esta migração roda o
  código novo sem as tabelas `mcp_*` e só as rotas do MCP falham (o resto do app não usa essas tabelas).

## Pendências do usuário

- Reiniciar o `pnpm dev` (o cliente do Prisma foi regenerado e a migração já está no banco local) e conectar de
  fato: `claude mcp add --transport http portfolio-dev http://localhost:3000/api/mcp`, abrir `/mcp` no Claude
  Code, autenticar e autorizar no navegador (precisa da sua sessão).
- Produção: aprovar commit, `dev` → `main` e a migração antes de usar o endereço da Vercel.

## Verificação

Revisão independente (Codex, `adversarial-review`, numa cópia só com os arquivos da tarefa e sem `.env`),
2026-11-09, em duas passadas. Primeira: dois achados altos, ambos na detecção de reuso da renovação, corrigidos e
cobertos por teste. Segunda: confirmou as duas correções e achou um médio, a rota `/api/oauth/revoke` respondia 200
mesmo com o banco fora do ar (agora 503, `tests/unit/mcp-revoke-route.test.ts`, vermelho antes da correção). (1) só
a renovação imediatamente anterior era lembrada: depois de R0 → R1 → R2, reusar R0 não revogava nada; (2) duas
renovações simultâneas com o mesmo token deixavam o vencedor vivo. O primeiro foi reproduzido por um teste
vermelho antes da correção; o segundo, pela natureza da corrida, passa por acaso ou pelo ramo novo, e o teste só
garante o resultado (ninguém fica conectado).

Em 2026-11-09, sobre o schema de teste `mcp_teste` e o servidor `mcp-teste` (porta 3140); nenhum dado real foi lido
ou mudado, e o `pnpm dev` da porta 3000 não foi tocado:

- unidade: `tests/unit/mcp-protocol.test.ts`, `tests/unit/mcp-revoke-route.test.ts` (PKCE com o vetor da RFC 7636, retornos permitidos, tokens, JSON-RPC,
  escopo) e `tests/unit/mcp-catalog-query.test.ts` (todo modelo do Prisma exposto ou excluído, nada sensível, só
  leituras no código das ferramentas, conversão de valores e filtros);
- integração: `tests/integration/mcp.test.ts`, 16 cenários no banco (registro restrito, autorização, código de uso
  único com PKCE, hash dos segredos, rotação e reuso de qualquer geração e simultâneo, revogação, troca de senha, protocolo, isolamento entre
  contas, concessões por área, filtros que não escapam, paginação, agregações, cotações só dos símbolos do
  usuário, nada gravado);
- e2e: `tests/e2e/mcp-connect.spec.ts` (descoberta, login → consentimento → token → ferramentas → Desconectar em
  Configuração, negar, pedido inválido e cabeçalhos anti-enquadramento, e sem rolagem horizontal da Configuração em
  320 a 430 px), em `desktop-chrome`, `mobile-chrome` e `mobile-safari`;
- `pnpm check` limpo e 218+ testes unitários passando; `next build` de produção (pasta `.next-*`) compilou e listou
  todas as rotas novas, inclusive as `/.well-known/*`;
- visual: a tela `/autorizar` e o painel em Configuração conferidos no navegador, nos tokens do app.

Observações fora desta spec: o formulário de `/entrar`, se enviado antes de a página hidratar, faz um GET nativo
e põe e-mail e senha na URL; é anterior a esta spec e não foi alterado. A suíte `pnpm check` falhava em
`area-nav.tsx` e `pension-shell.tsx` (trabalho em andamento da spec 110, de outro chat), não nos arquivos desta.

## Atualização pela spec 117 (2026-11-18)

- `visao_geral_investimentos` e `alocacao_vs_metas` devolvem dinheiro em reais como texto com duas casas, como as tabelas
  (antes iam como número de ponto flutuante). Competência pedida que não existe responde com a lista das que existem, e
  competência sem posições responde que não tem posições; erro de leitura vira erro da ferramenta, não "sem competências".
- O operador `diferente` de `consultar_tabela` e `agregar_tabela` inclui as linhas com valor nulo nas colunas opcionais.
- As descrições de `TargetPlan` e `AllocationTarget` no catálogo não prometem mais data de vigência (o plano é um só, editado
  no lugar).
