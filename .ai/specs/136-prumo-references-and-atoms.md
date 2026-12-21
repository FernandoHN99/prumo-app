# 136 — Referências ao nome Prumo, conexão só pelo endereço e átomos iguais no celular

Estado: no ar desde 2026-12-13; sem migração.

## Pedido

O usuário pediu (2026-12-10): trocar as referências ao nome antigo do app ("portfolio") por Prumo, inclusive no MCP;
na Configuração, em Conexões com assistentes, deixar só o endereço do MCP (sem o comando do Claude Code, porque o
endereço já serve ao Claude, Claude Code, Codex, ChatGPT e outros); revisar os componentes atômicos, sobretudo no
celular (as abas da alocação estavam maiores que os seletores dos cards); e corrigir o YTD do gráfico de patrimônio.

## Feito

- **Nome Prumo.** MCP: `serverInfo.name` `prumo` e `realm="prumo"`; propósitos dos HMAC (`prumo:ticker-check:v1`,
  `prumo:mcp-confirmation:v1`; os tokens vivos de no máximo 10 minutos deixam de valer); user-agent das cotações;
  `package.json` `prumo`. Backups saem com o prefixo `prumo-` e os `meu-portfolio-*` seguem aceitos
  (`src/modules/backup/domain/format-name.ts`, [formato](../../docs/backup-format.md#nome-dos-formatos)).
- **Conexões com assistentes:** só o endereço do MCP e a instrução de escolher OAuth, para qualquer assistente.
- **YTD:** em dezembro, com o ano completo, 12M e YTD dão a mesma faixa e o primeiro que batia ficava marcado; agora o
  período escolhido fica marcado (evolução do patrimônio e da posição).
- **Átomos:** seletores de gráficos, de cards e as abas da alocação usam o `Segmented` (ou `segmentedRoot` /
  `segmentedItem`), com o mesmo tamanho (32/28 px, 14 px no celular) e o ativo em `primary/10`; Horas/Valores das
  horas extras também. Selos feitos à mão (Comprar/Vender/Equilibrado, Liquidada) viraram `Badge`, com o tom novo
  `danger`. Os nomes do eixo do gráfico de alocação quebram em duas linhas quando não cabem.

## Ficou de fora (proposta; aguarda o usuário)

- `src/modules/portfolio`, `portfolio_months` e afins: "portfolio" aí é a carteira de investimentos, não o nome do app.
- Infraestrutura: ~~domínio `portfolio.exemplo.com.br`, bucket R2 `meu-portfolio-anexos`~~ (trocados: `prumo.exemplo.com.br` e `prumo-app-prod`), `RESEND_FROM`, segredo
  `PORTFOLIO_DATABASE_URL` (GitHub/Neon), volume `portfolio_postgres_data` do `compose.yaml` e
  `PRUMO_TEST_DIST_DIR` (usado no `.claude/launch.json`, em edição por outro chat). Trocar pede ação fora do código.
- O registro local do MCP no Claude Code do usuário ainda se chama `portfolio`/`portfolio-dev` (`~/.claude.json`).

## Verificação

`tsc`, `eslint`, 433 unitários, integração de backup (35) no schema `teste`, e2e `mcp-connect` e `backup` (28) na
porta 3140 com o schema `teste`; telas conferidas no navegador interno, largo e no celular.
