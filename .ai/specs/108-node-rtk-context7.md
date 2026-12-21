# 108 — Node pelo mise, RTK e Context7

Estado: concluída e verificada em 2026-11-05, após o usuário confiar no hook
do Codex e sua reescrita automática passar no teste. Escopo autorizado: preservar o fluxo
da spec 104, corrigir a resolução do Node e integrar RTK e Context7 no
Claude Code e no Codex. Sem mudança no aplicativo, dados ou publicação.

## Diagnóstico

- O mise tem Node 24.20.0 e o projeto o fixa em `.mise.toml` e `.nvmrc`.
  O terminal do agente resolvia `/opt/homebrew/bin/node`, ligado ao Node
  26.11.0 do Homebrew. Não havia ativação do mise em `.zprofile`/`.zshrc`.
- RTK não estava no PATH; Context7 não constava nos MCPs dos clientes.
- Há trabalho paralelo na spec 107 e nos arquivos financeiros: não tocar.

## Referências e decisões

- Toolkit consultado na revisão `21b71b68679c11184f49c23168852014bf6dde8b`:
  guias `docs/tools/03-rtk-token-proxy.md` e `12-context7.md`.
- Usar instalações e integrações oficiais, em escopo de usuário, sem
  duplicar hooks/MCPs; preservar configurações anteriores com backup local
  privado fora do repositório.
- Ativar mise no shell e usar o Node já instalado como padrão global,
  respeitando os pins de cada projeto; não remover o Node do Homebrew.
- Context7 recebe apenas perguntas sobre documentação pública. Tentar a
  conexão sem chave; não contratar serviço nem registrar credenciais no repo.
- RTK reduz saídas de comandos; não representa economia medida da sessão.

## Plano e critérios de aceite

1. Corrigir e conferir Node 24.20.0 em shells login e interativo novos.
2. Instalar RTK e registrar uma integração oficial por cliente, preservando
   permissões e saída completa por `rtk proxy`.
3. Configurar um Context7 por cliente e executar resolução de biblioteca e
   consulta documental pública, distinguindo conexão direta de uso pelo agente.
4. Atualizar `docs/ai-workflow.md` com uso, manutenção e limites observados;
   conferir sintaxe, links e diff, sem build/testes financeiros.

## Entrega

- Shell do usuário: shims do mise em `.zprofile`, ativação interativa em
  `.zshrc` e Node 24.20.0 como padrão global em `~/.config/mise/config.toml`.
  Reutilizado o runtime já instalado; pins locais e Node do Homebrew preservados.
- RTK 1.1.0 pelo Homebrew. Hook Claude no usuário, em modo `--hook-only`;
  hook Codex pelo inicializador oficial, que cria também a referência global
  ao `RTK.md`. Um registro por cliente; nenhuma permissão de sandbox ampliada.
- Context7 HTTP em escopo de usuário: `~/.claude.json` e
  `~/.codex/config.toml`. Sem chave ou cobrança nova. O CLI Codex ofereceu
  OAuth ao cadastrar; o fluxo foi interrompido porque o servidor respondeu
  sem autenticação e a consulta anônima funcionou nos dois clientes.
- Fonte durável de uso/manutenção: `docs/ai-workflow.md`. Relatório, backups
  anteriores e roteiro de restauração em diretório privado no estado local
  do usuário (`~/.local/state/my-portifolio-setup/`), fora do Git.

## Verificação e continuidade

Executado:

- Novos `/bin/zsh -lc` e `/bin/zsh -lic`: Node v24.20.0; `process.execPath`
  aponta para o runtime do mise. Fora do projeto, o padrão também é 24.20.0.
  O shell/snapshot já aberto do agente pode manter o PATH anterior: reiniciar
  o cliente/terminal ou usar `mise exec -- <comando>`.
- `claude mcp get context7`: conectado. `codex mcp get context7`: um servidor
  HTTP habilitado. MCP remoto responde como Context7 4.5.0.
- CLIs novos, com autenticação nativa existente, em fixture descartável fora
  do projeto e sem arquivos financeiros: ambos resolveram `/vercel/next.js`
  e consultaram `query-docs` sobre `cookies()` assíncrono. O índice ofereceu
  v16.2.9, não a v16.3.8 instalada no app; nenhuma implementação se baseou nisso.
- Claude: primeira execução do comando foi impedida pela allowlist estreita
  do teste após a reescrita. Repetido apenas o caso RTK com permissão específica
  para `rtk git status`: uma execução, sem negações, e audit log do RTK com
  `git status --short` → `rtk git status --short`. As permissões persistentes
  do projeto não foram alteradas.
- Codex: o processador oficial, testado diretamente com o protocolo
  `PreToolUse`, retorna a reescrita correta. Nos CLIs novos (inclusive
  `--no-daemon`), o comando permaneceu original. `hooks/list` confirmou
  `command: rtk hook codex`, `source: user`, `enabled: true`,
  `trustStatus: untrusted`, sem warnings/errors. Não foi usado bypass.
- `rtk proxy sh -c 'exit 7'`: código 7 preservado; saída integral do Git
  disponível por `rtk proxy git status`. `rtk gain --history` registra comandos;
  isso não mede o custo total de uma sessão.
- Repetir os inicializadores não duplicou hooks (um por cliente) nem a
  referência global do Codex. Configurações JSON/TOML válidas; links e
  `git diff --check` conferidos na entrega.

**Conclusão após a revisão do usuário (2026-11-05):** `hooks/list` confirmou
`trustStatus: trusted`, `enabled: true`, sem warnings/errors. Um novo
`codex --no-daemon exec`, em outra fixture descartável e com sandbox
`read-only`, recebeu o pedido de executar `git status --short` sem prefixo
manual. O evento de execução mostrou `rtk git status --short`, uma única
execução com código 0, e o audit log registrou a mesma reescrita. Os avisos
do Git sobre cache temporário bloqueado pelo sandbox foram preservados na
saída; não impediram a consulta. Nenhum bypass ou ampliação de permissões.
Evidências guardadas junto do relatório privado de setup. O Context7 também
passou a aparecer entre as ferramentas desta sessão do app; as consultas
funcionais anteriores foram feitas nos CLIs, não repetidas no desktop.

Sem build, testes financeiros, migração ou publicação: apenas configuração
de ferramentas e documentação. A verificação do CLI não prova execução no
app desktop. Não houve revisão independente; houve verificação funcional
por cliente e inspeção das configurações efetivamente carregadas.
