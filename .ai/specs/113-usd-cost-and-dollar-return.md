# 113 — Custo em dólar e rendimento em dólar das posições em USD

Estado: **no ar na produção desde 2026-11-16** (PR #6 (repositório anterior, privado), merge `04c7962`,
deploy `<id-do-deploy>`, com a migração `20261116205142_position_transaction_usd`), e o histórico real dos
ETFs foi corrigido no mesmo dia (backfill do dólar diário e `pnpm exec tsx .private/scripts/usd-history.ts fix --apply`, conferidos antes numa cópia
da produção no Neon). Falta o usuário conferir o card na produção e o celular. Ver "Plano" e "Verificação".
Origem: pedido do usuário em 2026-11-16, depois de auditar os ETFs dos EUA contra os recibos de ordens do Inter pelo MCP.
O rendimento do app é em reais e mistura o ganho do ativo com a variação do dólar entre a compra e hoje (o VXUS aparece
com perda de US$ 47 no Inter e ganho em reais no app). O usuário quer ver o rendimento em dólar, que deve bater com o
Inter, e o efeito do câmbio à parte.

## Fatos observados

- A produção (MCP `portfolio`, conta do usuário) é a fonte mais atual; o banco local e o schema de teste são cópias
  antigas. As quantidades de nov/26 dos seis ETFs batem com o Inter (VOO 4,57825986, VXUS 21,36208344, IAUM 31,28700427,
  GLDM 13,87541817, SIVR 3,19249442, XLE 4,46908199).
- `position_transactions` guardava `quantity`, `unitPriceBrl` e `amountBrl`, sem o valor em dólar nem o câmbio da
  operação. O custo em reais é um custo médio corrente (`applyMovements`, em `domain/position-history.ts`).
- `daily_quotes` com símbolo USD é esparso na produção (7 pontos antes de out/26): o câmbio "da data" não existe para a
  maioria das compras antigas. O app não consulta provedores ao abrir uma tela, então o fallback só funciona depois de
  um preenchimento único do dólar diário (PTAX do BCB, `fetchPtaxUsdPeriod`).
- Vários saldos eram `OPENING` (saldo inicial) pelo valor de fim de mês, e não compras pelo valor pago. Convertê-los em
  `CONTRIBUTION` não muda a quantidade, o patrimônio nem o rendimento total; muda a divisão mês a mês (o ganho entre a
  compra e o fim do mês passa a contar como efeito de preço daquele mês).
- ARGT: o saldo de dez/24 era uma linha só de 6,09534 cota. As ordens são 23/12/24 (6,0 cotas, US$ 435,98) e 10/01/25
  (US$ 7,23); a venda de 17/04/26 foi de 6,09534. Por subtração, a segunda ordem tem 0,09534 cota (preço implícito
  ~US$ 75,8, e não os US$ 87,88 do extrato; o extrato está estranho, decisão do usuário: valer a quantidade). Sem resíduo;
  ganho realizado US$ 62,07.
- VTI: o app tinha 1,68848556 cota (a corretora, 1,66494) e três movimentações que não existem na corretora (jan, jul e
  ago/25), neutralizadas dentro do valor da venda.

## Decisões

1. **Dados (opção b):** quatro campos opcionais em `position_transactions`: `amountUsd` (valor total da operação em US$),
   `exchangeRateBrl` (R$ por US$), `amountUsdSource` e `exchangeRateSource` (`INFORMED` ou `ESTIMATED`). Duas marcas
   porque o histórico tem o US$ do recibo (informado) e o câmbio da data (estimado). Migração aditiva, tudo nulo; o
   backup leva os campos pelo `ScalarFieldEnum`, sem mudar a versão (ver [formato do backup](../../docs/backup-format.md)).
2. **Fallback (opção a, nos registros sem US$):** `amountBrl ÷ câmbio da data`, com o câmbio diário do dia ou do dia útil
   anterior (até 7 dias), nunca o do mês, nunca para a frente. Sem câmbio, o custo em US$ fica indisponível e o card
   avisa, em vez de inventar. O US$ estimado marca o card como "aproximado".
3. **Cálculo** (`domain/usd-performance.ts`, parte do domínio puro, trilha própria ao lado da de reais, sem mexer nela):
   custo em US$ por custo médio (compra soma; venda baixa a parte proporcional às cotas e gera o ganho realizado em US$);
   valor atual em US$ = valor em reais ÷ câmbio da competência; rendimento do ativo = valor atual − custo; efeito
   cambial (em aberto) = rendimento total em aberto − rendimento do ativo × câmbio atual; nas vendas, ao câmbio de cada
   venda. O realizado é mostrado à parte do em aberto. O total em reais é o `gainBrl` do card, intocado.
4. **Card:** no "Rendimento", o botão discreto "Rendimento em dólar" abre um popover (mesmo padrão do "Melhor e pior
   mês"), só em posições em dólar (ativo cotado, `baseCurrency` USD, fora do caixa em dólar): rendimento do ativo em US$
   (valor atual − custo), efeito cambial, rendimento total em reais, o realizado nas vendas, câmbio médio das compras e
   câmbio atual.
5. **Formulário (tela e MCP, as mesmas regras):** em compra, venda e saldo inicial de ativo em dólar: valor total em US$
   (campo principal), câmbio e valor em reais opcionais. US$ e R$ → câmbio = R$ ÷ US$ (informado); só US$ → R$ pelo
   câmbio da data (estimado), com a prévia do câmbio usado antes de salvar (campo editável); só R$ (fluxo antigo) → US$
   estimado e rendimento aproximado. Avisos que não bloqueiam: câmbio a mais de 3% do diário e preço por cota a mais de
   25% da cotação da competência. Venda baixa o custo pelo médio. Corrigir sem tocar nos campos mantém o US$ gravado se
   dia, quantidade e valor em reais não mudaram; senão volta a estimar. Posição nova em dólar pede o custo em US$ do
   saldo inicial (opcional; vazio, estima pelo câmbio do dia da operação, nunca o do mês).
6. **MCP:** `registrar_movimentacao` e `corrigir_movimentacao` aceitam `transaction.amountUsd` e
   `transaction.exchangeRateBrl`; `incluir_posicao`, `addition.initialAmountUsd` e `initialExchangeRateBrl`. As
   descrições explicam as regras e o antes/depois traz `valorUsd`, `cambioBrl` e as origens.
7. **Histórico real:** `.private/scripts/usd-history.ts` (script privado, com as ordens reais; `pnpm exec tsx .private/scripts/usd-history.ts`): `backfill-fx` (PTAX), `fix` (as 20 ordens do Inter
   casadas por posição, data e quantidade, numa transação; sem `--apply` desfaz no fim e imprime o antes/depois de cada
   posição e do patrimônio de cada competência) e `check` (rendimento em US$ por posição, como a tela). Antes de
   aplicar: backup (`pnpm backup:export`) e snapshot do Neon.
   - As vendas de VTI (20/08/25) e ARGT (17/04/26) ganham a data real e **ficam na competência em que o caixa recebeu
     o dinheiro** (set/25 e mai/26): mover a competência tiraria milhares de reais do patrimônio de ago/25 e abr/26 sem
     contrapartida no caixa. Efeito: essas linhas só se editam pela tela com uma data dentro do mês delas.
   - Compras antigas viram `CONTRIBUTION` pelo valor pago; o saldo agregado do ARGT, do VXUS e do VOO de jun/26 vira uma
     linha por ordem.
   - IAUM: mar a jun/26 voltam a 14,47655316 (a diferença de 0,00655316 cota tinha ido para a compra de jul); jul/26 fica
     com 7,96058903 e o total de jul não muda.
   - VTI: a quantidade vira 1,66494 de dez/24 a ago/25 e as três movimentações falsas saem; a venda volta ao valor real
     da ordem (R$ 2.492,90). **Isto muda o patrimônio de dez/24 a ago/25** (mostrado no dry-run).
   - ARGT: dez/24 passa a ter 6,0 cota (a segunda ordem é de jan/25): **muda o patrimônio de dez/24 (≈ −R$ 48,81)**.

## Fora do escopo

- Imposto, taxas e IOF da corretora; rendimento em dólar de ativos que não são cotados em dólar (BTC, caixa em dólar).
- Mover as vendas de competência (ver decisão 7); criar o caixa em dólar das vendas.
- Gráfico ou série mensal do rendimento em dólar.

## Plano

Fase 1 — código (feita, `dev`, sem commit):
- Schema e migração `20261116205142_position_transaction_usd`.
- Domínio `usd-performance.ts` e `tests/unit/usd-performance.test.ts` (10 casos, com os números reais do ARGT).
- Aplicação: `usd-transactions.ts` (fallback, resolução, prévia), `position-transactions.ts`, `month-editing.ts` (posição
  nova), `get-position-history.ts` (`usd` na leitura), `edit-input.ts`, ação `previewUsdEntryAction`.
- Tela: `position-usd-breakdown.tsx` (card), diálogo de movimentação e formulário de posição.
- MCP: descrições e relatório de mudanças. `tests/integration/usd-transactions.test.ts` e `tests/e2e/position-usd.spec.ts`.

Fase 2 — publicação (aprovação do usuário): commit, PR `dev` → `main`, deploy (a migração roda sozinha), snapshot do Neon
antes e depois.

Fase 3 — dados reais (aprovação do usuário a cada passo; primeiro numa cópia da produção, depois na produção):
1. `pnpm exec tsx .private/scripts/usd-history.ts backfill-fx --user <e-mail>` (dry-run) e `--apply`.
2. `pnpm backup:export --user <e-mail>` e snapshot do Neon.
3. `pnpm exec tsx .private/scripts/usd-history.ts fix --user <e-mail> --report relatorio.md` (dry-run) → o usuário confere → `--apply`.
4. `pnpm exec tsx .private/scripts/usd-history.ts check --user <e-mail>`: tabela contra o Inter (VOO +238,47, VXUS −47,66, IAUM −160,34, GLDM +60,78,
   XLE +35,35, SIVR −100,44; diferença acima de US$ 1 se explica).

### Como foi feito e o que ficou

- Fase 2 feita em 2026-11-16 (PR #6). Sem snapshot novo do Neon: o plano aceita 1 e trocá-lo pedia apagar o existente
  (`snapshot-apos-deploy-2026-11-11`); a volta ficou no backup `backups/meu-portfolio-antes-spec113-2026-11-16.json`
  (fora do Git) e na janela de 6 horas do Neon.
- Fase 3 feita em 2026-11-16: 514 dias do dólar (PTAX) gravados em `daily_quotes`; histórico corrigido (20 ordens do
  Inter casadas; relatório em `backups/relatorio-historico-usd-2026-11-16.md`). Patrimônio alterado em 13 de 42
  competências, todas antes de jul/26 (dez/24 −R$ 91,06; jan a jun/25 de +R$ 80 a 90 por mês; jul/25 −R$ 20,32;
  ago/25 +R$ 46,36; mar a jun/26 de +R$ 1,35 a 1,60).
- Conferência `pnpm exec tsx .private/scripts/usd-history.ts check` (nov/26): custo em US$ igual ao do Inter nos seis ativos; rendimento a até US$ 5
  do Inter (VOO +236,64, VXUS −52,58, IAUM −164,72, GLDM +56,75, XLE +34,77, SIVR −100,98), pela cotação de momentos
  diferentes (a produção atualizou as cotações às 21:03). Realizado: VTI +US$ 20,40 e ARGT +US$ 62,07.
- A branch de cópia do Neon `copia-usd-113` serve só para a conferência e pode ser apagada.

## Verificação

- `pnpm check` (lint e tipos) e `pnpm exec tsx --test tests/unit/usd-performance.test.ts`: 10 de 10.
- `tests/integration/usd-transactions.test.ts` no schema `teste`: 7 de 7 (só US$; US$ e R$; só R$; corrigir mantém ou
  reestima; sem câmbio; ativo fora de USD recusado; rendimento em dólar na leitura).
- e2e (`tests/e2e/position-usd.spec.ts`, Chrome desktop, servidor no schema `teste`): 5 de 5.
- `fix` e `check` rodados nos dados reais (cópia e produção): relatórios idênticos, conferências do script todas aprovadas.
- Não verificado: o card e o formulário na produção, o celular.
