# 122 — Telas que se atualizam sozinhas quando os dados mudam

Estado: **implementada e conferida localmente em 2026-12-07, no ar desde 2026-12-07** (migrações aplicadas no deploy;
[Produção](../context/production.md)). O usuário deixou a escolha entre "puxar para atualizar" e
WebSocket com o arquiteto, e pediu que valha para todas as telas.
Origem: pedido do usuário em 2026-12-07: quando o Claude altera dados pelo MCP e o app está aberto, a tela muitas vezes não reflete a
mudança em tempo real.

## Fatos observados

- As gravações do MCP chamam `revalidatePath` (`refreshScreens`), que só invalida o cache do servidor: a próxima navegação lê dados novos,
  mas a página aberta no navegador não recebe nada.
- O app roda na Vercel com Neon. As funções da Vercel aceitam WebSocket (`upgradeWebSocket`, de `@vercel/functions`; a conexão cai no
  tempo máximo da função e o navegador reconecta), conferido na [documentação](https://vercel.com/docs/functions/websockets) em
  2026-12-07 (**correção:** a primeira versão desta spec dizia que não aceitavam). Mas quem grava é outra execução (tela, MCP, job):
  quem segura o socket não fica sabendo sozinho e precisaria de um serviço de mensagens ou de consultar o banco em laço.

## Decisões

- **Sem WebSocket; marca de mudança por usuário e consulta leve.** Uma linha por usuário em `user_change_marks` (`version`, `changed_at`),
  atualizada por **gatilhos no banco** (um por linha, `AFTER INSERT OR UPDATE OR DELETE`) em todas as tabelas de dados que têm `user_id`.
  Assim a marca muda por qualquer escritor: telas, MCP, restauração de backup, roteiros e o job de cotações (que reprecifica o mês corrente),
  sem lembrar de chamar nada em cada gravação. Fora dos gatilhos: sessões, senhas, conexões do MCP, papéis, o desfazer operacional e o
  registro de leituras de documentos. Um teste confere que toda tabela com `user_id` ou tem o gatilho ou está na lista de exceções.
- **`GET /api/live`** (sessão, `no-store`) devolve `{ version }`: uma consulta de uma linha pela chave primária.
- **`LiveRefresh`** (cliente, dentro do `AppFrame`, então em todas as telas com menu): com a aba visível, consulta a cada 15 s e também ao
  voltar o foco, ao ficar visível e ao voltar a conexão; se a versão difere daquela com que o servidor montou a tela, chama `router.refresh()`, que relê a tela mantendo o estado do
  navegador. A tela leva essa versão (`getChangeVersion`, lida pela guarda da página antes dos dados e reaproveitada pela moldura), então uma gravação do
  próprio usuário, que já volta montada com a versão nova, não é lida duas vezes. **Com um diálogo aberto adia** a atualização (nada muda embaixo de quem está digitando) e a faz quando ele fecha. Aba oculta não
  consulta; resposta 401 pausa as consultas por tempo até o foco, a visibilidade ou a conexão voltarem.
- **Puxar para atualizar no celular: não feito agora.** O gesto briga com a rolagem, o toque nos gráficos e a folha de baixo, e a
  atualização ao vivo mais a volta do foco (abrir o app já atualiza) resolvem o mesmo problema. Fica como opção, se o usuário ainda sentir
  falta.
- **Custo:** uma consulta de uma linha a cada 15 s por aba aberta e visível; mantém o Neon acordado enquanto o app está na tela.

## Fora do escopo

Atualização em menos de 15 s sem consulta (push), notificações do sistema, mostrar o que mudou.

## Plano

1. Migração: tabela `user_change_marks`, função e gatilhos; teste de cobertura das tabelas.
2. Rota `/api/live` e componente `LiveRefresh` no `AppFrame`.
3. Teste de ida e volta (outra aba muda os dados; a primeira atualiza) e verificação em todas as áreas.

## Verificação

Feita em 2026-12-07 (schema `teste`, servidor `saude-teste`):

- `tests/integration/live-marks.test.ts` (4 testes): toda tabela com `user_id` tem o gatilho ou está na lista de exceções (e as exceções não o têm);
  inserir, alterar e apagar sobem a marca só do dono; ligar e desligar uma área sobem a marca; uma gravação em lote sobe e a exclusão do usuário em
  cascata não falha.
- `tests/e2e/live-refresh.spec.ts` (2 cenários em Chrome, Android e iPhone/WebKit): outro aparelho registra uma dose e a primeira tela se atualiza
  sozinha em até ~45 s; com um diálogo aberto ela espera (o texto digitado fica) e atualiza assim que ele fecha.
- Sem laço de atualização: com a tela parada por 34 s, a marca não muda e não há nova leitura da tela em `/`, `/posicoes`, `/remedios`,
  `/configuracao` e `/clt-pj`.
- Todos os testes de integração e e2e que gravam passaram com os gatilhos ligados (a restauração de backup também).

**Revisão independente (2026-12-07)** apontou, e foi corrigido: o `LiveRefresh` parava para sempre num 401 (agora pausa e volta com o foco); a função do gatilho
dependia do `search_path` de quem grava (migração `live_change_marks_search_path` a fixa no schema do app). Ficaram como notas: a consulta lê a sessão e a marca (duas
leituras, não uma, porque o cache da sessão está desligado desde a spec 106); a releitura redundante depois de uma gravação do próprio usuário, também apontada, foi eliminada em seguida (ela atropelava uma navegação no WebKit, num e2e: a tela
passou a carregar a versão com que foi montada); uma restauração de backup sobe a mesma linha uma vez por linha gravada (não medido).

Visto também no navegador interno do app e no Chrome do usuário (conta de teste no schema `teste`): ligar Remédios na Configuração põe a área no menu na hora;
uma dose gravada por fora do app (como o MCP faria) aparece na tela aberta, sem tocar em nada, em até 15 s (Doses de 1 para 2, total de 0,25 para 0,5 mg).

**Não medido:** o custo no Neon em produção (uma leitura de uma linha a cada 15 s por aba visível) e o tempo de restauração de um backup grande com os
gatilhos (a restauração dos testes é pequena).
