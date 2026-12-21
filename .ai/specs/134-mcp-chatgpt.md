# 134 — MCP: conexão pelo ChatGPT

Estado: pedido do usuário em 2026-12-10, com a aprovação do plano dispensada;
implementada, revisada e conferida localmente no mesmo dia, no ar desde a publicação do mesmo dia ([Produção](../context/production.md)); sem migração.

Origem: no "Add custom MCP server" do ChatGPT, sem autenticação o app respondia o 401
("The MCP server denied access") e, com OAuth, o registro dinâmico recusava o endereço de
retorno do ChatGPT. O Claude já funcionava e tem de continuar igual.

## Plano

Retornos do ChatGPT, registro tolerante, `offline_access`, `securitySchemes`, convivência com a
revisão 2026-07-28 do protocolo e textos que não falem só do Claude.

## Decisões

- **Retornos** ([documentação da OpenAI](https://developers.openai.com/plugins/build/auth)):
  `https://chatgpt.com/connector_platform_oauth_redirect` e
  `https://chatgpt.com/connector/oauth/{callback_id}`, este conferido no texto cru (um só
  segmento `A-Z a-z 0-9 _ -`, até 128; sem porta, consulta, fragmento, credenciais ou `%xx`).
  Na autorização o retorno continua sendo o registrado, exato.
- **Registro** (RFC 7591, §3.2.1): vale quando `grant_types` inclui `authorization_code`, com
  os extras ignorados; a preferência por outro `token_endpoint_auth_method` vira `none`. A
  resposta diz o que ficou registrado. PKCE S256, limite por hora e limpeza do nome como antes.
- **`offline_access`** é aceito no pedido e anunciado só nos metadados do servidor de
  autorização (não nos do recurso nem no `WWW-Authenticate`). Não é permissão: sai antes de
  resolver o escopo, e um pedido só com ele oferece apenas leitura. Os demais desconhecidos
  continuam recusados.
- **`tools/list`**: cada ferramenta declara `securitySchemes` (`oauth2`, `leitura` ou
  `escrita`), também em `_meta`. É descrição; o escopo segue conferido em cada chamada.
- **Protocolo 2026-07-28**: não implementado. Essa revisão não tem `initialize`; um cliente que
  atende as duas eras tenta o pedido novo e, num `400` sem erro "moderno" (`-32020`, `-32021`,
  `-32022`), volta ao `initialize`
  ([transporte](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http#backward-compatibility),
  [versões](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning#backward-compatibility-with-initialization-based-versions)).
  Antes o servidor ignorava o cabeçalho e respondia `200` com `-32601` ao `server/discover`,
  caso que o texto do HTTP não cobre, e atendia `tools/list` no formato antigo. Agora o pedido
  autenticado com `MCP-Protocol-Version` de 2026-07-28 em diante, que não seja `initialize`,
  recebe `400` com `-32600` (a
  [2025-06-18](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports#protocol-version-header)
  já manda recusar versão não suportada). O CORS passa a aceitar `mcp-method` e `mcp-name`.
- Cabeçalhos de versões anteriores que o servidor não conhece (como `2025-11-25`) continuam
  ignorados, apesar do "MUST" da 2025-06-18, para não mudar o que o Claude faz hoje.
- **Textos**: "assistente" onde valia só "Claude"; o painel passa a "Conexões com assistentes",
  com a instrução do ChatGPT.

## Fora do escopo

Protocolo 2026-07-28 sem estado, Client ID Metadata Documents (o ChatGPT usa o registro
dinâmico), `_meta["mcp/www_authenticate"]` nos erros de ferramenta (reconectar para ganhar a
escrita é manual), publicação e mudança de modelo de dados.

## Critérios de aceite

- O ChatGPT simulado conclui descoberta, registro, autorização, token, `initialize`,
  `tools/list`, `tools/call` e renovação.
- Retornos parecidos com os do ChatGPT, mas fora do formato, são recusados.
- `offline_access` não amplia a permissão.
- O fluxo do Claude e os cenários anteriores continuam passando.

## Verificação

- 2026-12-10: 419 testes unitários; 80 de integração (`mcp*` e `investments-review`, schema `teste`), com o cenário do
  ChatGPT; `mcp-connect` e `mcp-write-areas` no `mcp-teste` em `desktop-chrome`, `mobile-chrome` e `mobile-safari`:
  23 passaram e 1 foi pulado (a largura no `mobile-chrome`, por desenho).
- ESLint sem problemas. `pnpm check` não fecha nesta máquina: 10 erros de tipo, todos em tipos gerados nas pastas
  `.next*`; nenhum em `src`, `tests` ou `scripts`.
- `/autorizar` e o painel da Configuração vistos em 1280 e 375 px, sem rolagem lateral.
- Não conferido: o ChatGPT real (depende da publicação) e o Claude real depois da mudança; `backup` e
  `settings-horizontal-overflow` (só o texto esperado mudou).
- Depois: build de produção concluído e revisão independente, somente leitura (subagente), sem achados.

## Riscos e o que olhar no teste real

- Phishing de consentimento: alguém pode começar o fluxo no próprio ChatGPT e mandar o link ao dono; a defesa é
  o aviso da tela e o vínculo do `state` feito pelo ChatGPT (não verificado). É a mesma confiança dada ao claude.ai.
- Conferir qual retorno o ChatGPT usa (o fixo ou o `{callback_id}`) e se, para ganhar a escrita, basta reconectar.
