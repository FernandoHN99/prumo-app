# 133 — Celular: puxar para atualizar

## Estado

No ar desde 2026-12-09. Sem migração.

## Origem

Pedido do usuário em 2026-12-09: apesar da releitura automática ([spec 122](122-live-refresh.md)), quer o controle
manual de puxar a tela para baixo para recarregar os dados dela.

## Decisões

- `PullToRefresh` no `AppFrame`: relê a tela com `router.refresh()`, mantendo filtros e estado. Não busca cotações.
- Não vale com diálogo, folha, lista ou menu abertos, dentro de lista já rolada, em gesto lateral ou sem conexão.
- O puxar para atualizar do navegador fica desligado (`overscroll-behavior-y: contain`).

## Verificação

`tests/e2e/pull-to-refresh.spec.ts` (celular). Falta conferir o gesto num iPhone real.
