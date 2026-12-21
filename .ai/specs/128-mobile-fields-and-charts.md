# 128 — Celular: campos num padrão só e gráficos sem seleção de texto

Estado: plano **aprovado em 2026-12-07** e no ar desde
2026-12-08 (ver "Verificação").
Origem: pedido do usuário em 2026-12-07: há incoerências de tamanho entre os
campos no celular, e ao pressionar um gráfico o celular seleciona os rótulos
dos eixos. Referências de bom uso no toque: Evolução do patrimônio e Rendimento.

## O que foi observado (navegador interno, 375 px, `pointer: coarse`)

Campos:

- A regra global da spec 031 força 16 px no texto digitado, mas só nele:
  prefixos e sufixos (`R$`, `%`, `p.p.`, `mg`) ficam em 10 a 12 px, e botões
  segmentados e listas de opções em 12 px.
- A mesma regra anula os campos feitos para serem maiores (dose do remédio e
  valor editável no card, `text-lg`).
- Alturas diferentes: 32 px (metas, cotações, seletor `sm`), 36 px (padrão),
  40 px (buscas) e 48 px (dose).
- Não há componente de campo: cerca de 60 campos repetem `inputClass` de
  `portfolio/ui/edit-dialogs.tsx` ou escrevem a própria classe.
- "Sem estratégia" aparece cortado no formulário da posição.

Gráficos (11 arquivos com Recharts, todos com `useTouchTooltip`):

- Nenhum desliga a seleção: o texto dos eixos e o contêiner estão com
  `user-select: auto`, inclusive nos dois usados como referência.
- Nenhum declara `touch-action`.

## Plano

1. **Campo do núcleo** em `src/components/ui/field.ts` (`tailwind-variants`),
   com prefixo e sufixo. No toque: 44 px de altura (40 px dentro de tabelas),
   texto de 16 px, prefixo e sufixo de 14 px; o campo de destaque (dose, valor
   do card) mantém 18 px. No mouse nada muda. Campos, seletores, data, busca e
   gatilhos com cara de campo passam a usá-lo.
2. **Moldura do gráfico** (`ChartFrame`): altura, `useTouchTooltip`, sem
   seleção nem menu de toque longo, `touch-action: pan-y` (o gráfico de
   contribuição por posição, que rola de lado, mantém as duas direções). Todos
   os gráficos passam por ela; as legendas junto do gráfico também não são
   selecionáveis. Os valores continuam selecionáveis nas tabelas.
3. **Trava**: teste que falha quando surge `ResponsiveContainer` fora da
   moldura ou campo de texto sem o estilo do núcleo; regra no guia de estilos.
4. Verificar no navegador (celular e tela larga) cada formulário e gráfico,
   `pnpm check` e revisão independente. A seleção por toque longo só se
   confirma no aparelho do usuário.

## Fora do escopo

- Nome e ícone do aplicativo: em discussão; ganham spec própria quando
  decididos.
- Mudar o desenho dos gráficos, as cores ou os cálculos.

## Como ficou

- Peças: `components/ui/field.ts` (`field`, `inputClass`, `adornmentClass`,
  `fieldBox`) e `components/product/chart-frame.tsx` (`ChartFrame`);
  `use-touch-tooltip` passou para `components/product`.
- Pequenas mudanças aceitas também no mouse, pela padronização: unidades presas
  ao campo em 11 px (antes 10 a 12 px), raio do campo das cotações igual aos
  demais e folga lateral do campo de rentabilidade.
- **Ficaram como estavam** os botões segmentados do núcleo (cards, topo,
  CLT × PJ): são escolhas, não campos de digitação. Só os do lançamento de
  Gastos familiares cresceram no toque.

## Verificação

- `pnpm lint` e os testes unitários passam, com `mobile-standards.test.ts`
  (conferido que ele falha com um campo e um gráfico fora do padrão). O
  `tsc` não aponta erro em `src/` nem em `tests/`; sobram os das pastas
  `.next*` de servidores de teste antigos.
- Navegador interno, 375 px com `pointer: coarse`: formulários de posição,
  lançamento, mês, remédio, dose, ajustes (projeção, metas, CLT × PJ), buscas e
  cotações; gráficos da Visão geral, posição, Projeção, Recebimentos, horas
  extras e Remédios sem seleção nos rótulos. Tela larga: campos em 12 px e a
  indicação do gráfico no mouse como antes.
- Revisão independente por subagente somente leitura (o Codex não está
  instalado neste computador): sem achado grave; corrigidos a altura da grade
  de horas pagas no mouse, as legendas compartilhadas, o zoom de pinça sobre o
  gráfico e furos do teste.
- **Falta no aparelho do usuário**: toque longo e arraste nos gráficos, e o
  zoom do iPhone ao focar um campo.
