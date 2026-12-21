# 125 — Velocidade percebida: skeleton, gráficos sob demanda e timeouts

Estado: **implementada, revisada e conferida localmente em 2026-12-07**, no ar desde 2026-12-07. Faltam rede lenta, celular real e medir em produção.
Origem: pedido do usuário em 2026-12-07 (`/new-task`): avaliar uma lista de boas práticas de desempenho e aplicar só as que
fazem sentido para um app pessoal, sem exagero e sem mudar o que já funciona.

## Fatos observados (2026-12-07)

- Já resolvido: fontes hospedadas e limitadas (`next/font/google`, Geist e Geist Mono); Vercel em `gru1` (São Paulo) e Neon em
  `aws-sa-east-1`; 42 `@@index` no Prisma; nenhuma imagem (`next/image` e `<img>` não existem); nenhum script de terceiros;
  compressão, CDN e cache dos estáticos são da Vercel; cotações só pelo job agendado; consultas medidas na [spec 119](119-areas-audit.md).
- Não há nenhum `loading.tsx`, `Suspense` nem `next/dynamic`: a navegação fica parada até o servidor terminar a tela (13 a 39 consultas).
- O `recharts` entra em 12 componentes e no JavaScript de todas as telas que os importam (190 a 434 KB gzip por tela, spec 119 B7).
- `date-fns` está em `dependencies` e nenhum arquivo o importa.
- Chamadas externas do servidor: BCB, Tesouro e provedores de cotação já têm `AbortSignal.timeout`; o R2 (`documents/infrastructure/storage/r2.ts`) não.
- A moldura (barra lateral) é montada dentro de cada página, não num `layout`; então um `loading.tsx` troca a tela inteira.

## Decisões

1. **Skeleton por rota**, um componente só (`PageSkeleton`), estático, com a barra lateral expandida como molde. Respeita
   `prefers-reduced-motion`. O `loading.tsx` começa a resposta antes de a página decidir, e um `notFound()` sairia como 200; por isso:
   cada área tem um `layout.tsx` que confere a concessão **fora** do esqueleto (o 404 continua); **não há `loading.tsx` na raiz** (a Visão
   geral usa `<Suspense>` dentro da página, depois da conferência); a Configuração fica sem esqueleto, para `/configuracao#backup`
   continuar rolando até a seção. O redirecionamento da posição sem aquele mês passa a acontecer no navegador.
2. **Gráficos sob demanda** com `next/dynamic` e altura reservada, para não saltar o layout. Só o que está abaixo da dobra ou atrás de aba.
3. **Remover `date-fns`** (sem uso).
4. **Timeout no R2** (`AbortSignal.timeout`), como nos demais provedores.
5. **Medir antes e depois**: tamanho do JavaScript por tela num build à parte e tempo de navegação no navegador.

## Fora do escopo

- Cache entre pedidos do resumo de cotações do cabeçalho e unificação das leituras de Posição, Posições e Cotações (decisões 2 e 4 da
  spec 119), React Compiler, Speed Insights, virtualização e paginação (Gastos tem 514 lançamentos, 147 KB; aceitável), fila, OpenTelemetry.
- Mudança de regra, de visual definitivo ou de modelo de dados; migração; publicação.

## Plano

1. `PageSkeleton` + `loading.tsx` nas 11 telas do app.
2. `next/dynamic` nos gráficos; conferir tamanho antes e depois.
3. Remover `date-fns`; timeout no R2.
4. Verificação: `pnpm check`, testes unitários, navegador (largo e celular, rede lenta).

## Verificação

- `pnpm check` verde; 387 testes unitários passam.
- Build de produção no schema `teste`, conta nova: áreas desligadas respondem 404 (Previdência, Gastos, Recebimentos, Horas extras,
  Remédios) e as ligadas 200.
- e2e (`desktop-chrome`): 45 passaram, 19 pulados, 13 falharam, todos em `position-history`, que procura ativos da carteira original
  ("Bitcoin 01", "Porquinho") ausentes na conta do schema `teste`. Rodado antes das três correções da revisão; `mobile-*` não rodou.
- Revisão independente (subagente, leitura): sem impeditivos. Corrigidos a âncora do backup, as alturas reservadas e o aviso do esqueleto
  para leitor de tela.
- JavaScript por tela (gzip, antes → depois): Posição 436 → 303 KB, Recebimentos 379 → 266, Horas extras 361 → 249, Remédios 358 → 246;
  Visão geral e Posições sem queda no manifesto.
- Navegador interno, largo e 375 px: Visão geral, Posições, detalhe, Recebimentos e Configuração, sem rolagem horizontal nem erro no console.
- **Pendente:** celular real, rede lenta, tempo de navegação em produção.
