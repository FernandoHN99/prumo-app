# 132 — Celular: textos maiores e campos do mês empilhados

## Estado

No ar desde 2026-12-09. Sem migração.

## Origem

Pedido do usuário em 2026-12-09, só para o celular (referência: iPhone 16 Plus, 430 px): os três campos de
saída do "Lançar mês" ficavam apertados lado a lado, e as fontes, em especial as do menu, pareciam pequenas.

## Decisões

- Escala central em `globals.css`, abaixo de `sm` (o computador não muda): 12 px é o mínimo (rótulos, selos, eixos
  de gráfico); 14 px o texto de apoio; 16 px itens do menu e campos; botões e abas 15 px com 40 px de altura (ajuste pedido em
  2026-12-09: 16/44 pareceram grandes); seletores de poucas opções (`Segmented` e os filtros de gráfico) ficam
  mais compactos, 14 px e cerca de 30 px de altura. Texto pequeno usa `text-[length:var(--fs-N)]` ([guia de estilos](../../docs/style-guide.md)).
- Cartão, PIX e VA/VR, os totais do ano e os valores dos meses (Renda) ficam um abaixo do outro no celular.
- A faixa de indicadores da Visão geral vira grade de duas colunas; tabelas só para leitor de tela ficam em `div.sr-only`
  (a tabela sozinha alargava a página).
- `crypto.randomUUID` ganhou `randomId()` (`src/lib/random-id.ts`): em HTTP no IP da rede (teste no celular) a função não existe.

## Critérios de aceite

- Em 430 px, nenhuma tela ou janela rola para o lado, nada fica abaixo de 12 px, botão abaixo de 15 px ou de 40 px de altura.
- No computador, os tamanhos são os de antes.

## Verificação

Roteiro de 52 telas e janelas (todas as áreas, com dados na conta de teste, mais Entrar, Redefinir e Autorizar) medido em
iPhone 16 Plus: 52 sem pendência, e as imagens conferidas.

## Limites

- Falta conferir num iPhone real e a lista de pessoas de Gastos familiares (componente sem ponto de entrada na tela).
