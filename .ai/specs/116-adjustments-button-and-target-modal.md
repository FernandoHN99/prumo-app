# 116 — Botão "Ajustes" padrão e metas da carteira em modal na Visão geral

Estado: **implementada e conferida localmente em 2026-11-17** (na `dev`, sem publicação, sem migração); as quatro fases do "Plano" estão feitas. Falta o usuário ver o modal com os dados reais.
Origem: pedido do usuário em 2026-11-17: os ajustes e as regras ficam dentro de cada aba (CLT × PJ tem "Ajustes", as
Horas extras têm "Regras"), mas as metas da carteira foram para a Configuração. Ele quer **padronizar tudo como
"Ajustes", com o mesmo símbolo**, tirar as metas da Configuração e levá-las para a **Visão geral ("Patrimônio
consolidado")**, atrás de um botão "Ajustes" que abre um modal com o editor de hoje ("talvez o modal fique mais estreito,
mas fica mais padronizado"), e deixar isso **padrão para todas as abas**. Na Configuração ficam só o backup dos dados, as
Conexões com o Claude, o histórico e o botão Sair.
Objetivo: cada tela com ajustes próprios os abre pelo mesmo botão e o mesmo tipo de modal; a Configuração fica enxuta.

## Fatos observados

- A spec 112 fez a Configuração em duas abas (Geral e Investimentos). Investimentos é o editor de metas (`TargetEditor`),
  página inteira com cabeçalho, duas colunas (editor e prévia de comprar e vender) e barra de salvar fixa no rodapé.
- Horas extras: botão "Regras" (`ScalesIcon`) abre `OvertimeRulesDialog`. CLT × PJ (spec 114, em andamento em outro chat):
  botão "Ajustes" (`SlidersHorizontalIcon`) abre `SettingsDialog`. Gastos familiares, Recebimentos e Previdência não têm
  ajustes: o `ContactsDialog` de Gastos não é aberto por tela nenhuma (código sem uso).
- `saveTargetPlanAction` já revalida `/` (a Visão geral), então salvar as metas no modal atualiza a tela.

## Decisões

1. **Um componente só**, `AdjustmentsButton` (`src/components/product/adjustments-button.tsx`): botão secundário do topo
   (`headerButton`), ícone `SlidersHorizontalIcon` duotone na cor primária e o texto "Ajustes". Usado em Visão geral
   (metas), Horas extras (era "Regras") e CLT × PJ. Área sem ajustes não ganha botão vazio.
2. **Metas da carteira em modal na Visão geral**, no canto do cabeçalho "Patrimônio consolidado". O modal carrega o editor
   **ao abrir** (ação `loadTargetEditorAction`), para a Visão geral não pagar a consulta toda vez; é largo, com o editor e,
   a partir de `lg`, a prévia de comprar e vender ao lado (no celular a prévia continua fora, como na spec 080); a
   barra de salvar vai para o rodapé do modal. Fechar com alterações por salvar pergunta antes de descartar. `?ajustes=1`
   abre o modal direto (usado pelo redirecionamento e pelos testes). O mês da prévia é o da competência aberta.
3. **Configuração só com** Backup dos dados (com o histórico de importações), Conexões com o Claude e a conta com o botão
   Sair, numa página só, **sem abas** (saem `SettingsTabs`, `?secao=` e o slot `tabs` do `AppShell`).
   `/configuracao?secao=investimentos` (e o `?mes=`) redireciona para `/?ajustes=1` na mesma competência.
4. **Padrão para as demais abas**: a regra vale para qualquer tela que ganhe ajustes (botão "Ajustes" no cabeçalho, modal),
   registrada no guia de estilos.

## Fora do escopo

- Criar ajustes novos em Gastos familiares, Recebimentos ou Previdência; apagar o `ContactsDialog` sem uso.
- Mudar o conteúdo ou as regras das metas e das regras de horas extras.
- Mexer na lógica do CLT × PJ (outro chat, spec 114): só o botão passa a usar o componente comum.

## Plano

Fase 1 — **botão comum**: `AdjustmentsButton`; Horas extras e CLT × PJ o usam (e o modal das horas extras passa a se
chamar "Ajustes").
Fase 2 — **metas em modal**: ação de carga, `TargetEditor` sem a casca de página (cabeçalho, barra fixa), `TargetSettingsDialog`,
botão e `?ajustes=1` na Visão geral.
Fase 3 — **Configuração enxuta**: página sem abas, redirecionamento, remoção de `src/modules/settings/` e do slot `tabs`.
Fase 4 — **testes e documentos**: e2e que abriam as metas em `/configuracao?secao=investimentos`, guia de estilos, Estado atual,
spec 112 (nota de que as abas saíram), índice de specs; revisão em voltas.

## Verificação

Em 2026-11-17, no servidor `recebimentos-teste` (schema `teste`; o usuário de teste recebeu Gastos familiares e Recebimentos só
durante a conferência):

- `pnpm check` (lint e tipos) sem erros; unitários `full-backup-format`, `backup-summary` e `import-history` passam (o
  `settings-sections` saiu com o módulo).
- e2e (desktop, Android e iPhone): passaram `backup` (Configuração sem abas, botão Ajustes na Visão geral abrindo o modal,
  histórico, exportar, importar numa conta nova), `target-settings-adjustments` (o editor no modal, inclusive o gesto de
  toque que rola o corpo do modal), `area-navigation` (sem abas na Configuração, redirecionamento de
  `/configuracao?secao=investimentos` para `/?ajustes=1`, fechar o modal com meta por salvar pergunta antes),
  `settings-horizontal-overflow` (modal e Configuração de 320 a 430 px sem rolagem lateral) e o `clt-pj` (o botão comum).
- Capturas conferidas: Visão geral com o botão Ajustes no cabeçalho, modal largo com editor e prévia (1440 px) e o modal no
  celular (390 px).
- Falhas que **não** vêm desta spec, por dados do schema `teste`: `home` (filtros e tabela de posições), `auto-income`
  (movimentações por tipo), `iphone-mobile-review` (formulário da posição) e `overtime` ("sem rolagem lateral": o usuário de
  teste não tem meses de horas extras, então a tabela não tem as colunas esperadas); não rodei num baseline limpo.
- **Não conferido**: o modal com os dados reais do usuário e no iPhone físico. O `AdjustmentsButton` também entrou no
  `compensation-view.tsx` do CLT × PJ (spec 114, outro chat, ainda sem commit): só o botão mudou.
