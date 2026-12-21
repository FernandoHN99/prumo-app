# 127 — MCP: Previdência e Projeção

Estado: pedido do usuário em 2026-12-07, depois da publicação das specs 120 a 126;
implementada e conferida localmente no mesmo dia, no ar desde 2026-12-08; sem migração.

Origem: o usuário perguntou se o MCP acompanhava as últimas mudanças. A Projeção
([spec 124](124-wealth-projection.md)) não existia nele, e a Previdência só tinha os
dados brutos: quem somasse `income_payslips` pelo mês trabalhado chegaria a um número
diferente do da tela ([spec 123](123-pension-receipt-year.md)). Ele pediu as duas.

## Decisões

- Duas ferramentas **só de leitura** em `modules/mcp/application/planning-tools.ts`:
  `resumo_previdencia` e `projecao_patrimonio`. Nenhuma grava; valem para conexões
  só de leitura.
- **O mesmo cálculo das telas.** A Previdência usa `getPensionData` e
  `summarizePensionYear`. Na Projeção, os padrões, os limites, os cenários e o modo
  "pela meta" saem da tela para `portfolio/domain/projection.ts` (`PROJECTION_DEFAULTS`,
  `PROJECTION_LIMITS`, `startingAssumptions`, `simulate`, `formatDuration`), e a tela
  passa a usá-los, sem mudar o que mostra.
- **Áreas como nas páginas:** a Previdência exige Investimentos e Previdência (lê os
  holerites do próprio usuário mesmo com Recebimentos desligado, como a tela); a
  Projeção exige Investimentos.
- **Nada em silêncio:** ano sem dados responde quais anos existem; `anos` e `meta`
  juntos, ou um argumento desconhecido, são recusados; a resposta da Projeção traz as
  premissas usadas e a origem de cada uma (histórico, padrão ou informado).
- Dinheiro em reais como texto com duas casas; percentuais e contagens como número.
- As instruções do servidor e a descrição de `income_payslips` passam a dizer a regra
  do mês de recebimento e apontam as ferramentas.

## Fora do escopo

Gravar cenários ou premissas, escrita em Previdência, série mensal completa da
Projeção (vai a tabela anual), Monte Carlo.

## Critérios de aceite

- Os números das duas ferramentas são os das telas para os mesmos dados.
- Sem a área, a resposta explica que ela não está ligada.
- Um usuário nunca vê dados de outro.
- A tela da Projeção continua igual.

## Ajustes da revisão

Revisor independente somente leitura (2026-12-07): nenhum erro de cálculo, de escopo ou de autorização, nem mudança na
tela da Projeção. Quatro pontos sobre como o Claude poderia ler as respostas, corrigidos:

- pela meta, `patrimonio` e `rendimento` vão só no cenário base (nos outros dois seriam os do mês do base, não os de
  quando chegam), e há um aviso quando o base não chega em 50 anos;
- cada holerite traz `bruto`, `proporcional`, `dias` e `valor_no_periodo`;
- a Previdência ganhou linha própria na tela de autorização (antes vinha no rótulo de Recebimentos, que depende de
  outra área);
- descrições mais exatas (data presumida das férias, holerites ainda não lançados, base da meta).

## Verificação

- 2026-12-07: 402 testes unitários e 67 de integração do MCP (schema `teste`), lint, tipos do código e build de
  produção; `tests/e2e/mcp-write-areas.spec.ts` no servidor de teste.
- Navegador interno com a conta de teste: os números de `projecao_patrimonio` (pelo prazo e pela meta) são os da tela, e
  os de `resumo_previdencia` também, mas só nos aportes (essa conta não tem holerites; a renda e o limite com holerites
  estão nos testes de integração); Projeção em 375 px sem rolagem lateral; tela de autorização com a linha Previdência.
- `pnpm check` não fecha nesta máquina por tipos gerados em pastas `.next*` de servidores de desenvolvimento; nenhum
  erro em `src`, `tests` ou `scripts`.
- Não conferido: o Claude real chamando as ferramentas (depende da publicação e de reconectar).

