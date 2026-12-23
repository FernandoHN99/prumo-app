# Specs

Esta pasta organiza a implementação em fatias pequenas e revisáveis.

## Índice

- [001 — Fundação da aplicação](001-foundation.md): concluída.
- [002 — Importação auditável do Excel](002-excel-import.md): concluída; removida pela 047.
- [003 — Atualização mensal manual](003-manual-monthly-update.md): concluída; tabelas removidas pela 049.
- [004 — Shell visual dark e revisão](004-dark-product-shell.md): concluída.
- [005 — Domínio inicial da carteira](005-portfolio-domain.md): concluída.
- [006 — Edição das posições do rascunho](006-draft-position-editing.md): concluída.
- [007 — Classificações e metas de alocação](007-allocation-data.md): concluída.
- [008 — Tela de alocação](008-allocation-view.md): concluída.
- [009 — Rótulo e valor de rebalanceamento](009-rebalance-labels.md): concluída.
- [010 — Navegação no topo e seletor global de mês](010-global-shell-month-selector.md): concluída.
- [011 — Visão Geral](011-overview-tab.md): concluída.
- [012 — Rebalanceamento na Visão Geral](012-rebalancing-in-overview.md): concluída.
- [013 — Posições: filtros e consulta](013-positions-filters.md): concluída.
- [014 — Configuração da carteira](014-target-settings.md): concluída.
- [015 — Transições sem recarregamento](015-seamless-transitions.md): concluída.
- [016 — Histórico de uma posição e de um ativo](016-position-history.md): concluída.
- [017 — Posições: edição](017-positions-editing.md): concluída.
- [018 — Faixa de tolerância ajustável](018-adjustable-tolerance.md): concluída.
- [019 — Modo de edição com lápis](019-pencil-edit-mode.md): concluída; substituída pela 043.
- [020 — Cotações diárias e atualização ao abrir](020-daily-quotes.md): concluída; a atualização manual saiu na 051.
- [021 — Virada de mês automática](021-automatic-month-rollover.md): concluída.
- [022 — Página de cotações em Posições](022-quotes-page.md): concluída.
- [023 — Linha do tempo compacta](023-compact-month-timeline.md): concluída.
- [024 — Visão Geral: duração, variação no período e hover](024-overview-adjustments.md): concluída.
- [025 — Listas de seleção estilizadas](025-styled-pickers.md): concluída.
- [026 — Inclusão de posição com conta, instituição, ativo e vencimento novos](026-new-position-entities.md): concluída.
- [027 — Ajustes na configuração de metas](027-target-settings-adjustments.md): concluída.
- [028 — Regras de cotação: fechamento, edição restrita e histórico global](028-quote-rules.md): concluída.
- [029 — Histórico de 3 anos ao incluir um ativo](029-asset-price-history.md): concluída.
- [030 — Visão Geral: meses do calendário, início do período e metas sem posição](030-overview-calendar-comparisons.md): concluída.
- [031 — Posições: vencimento, filtros em cascata e campos de 16 px](031-positions-cascading-filters.md): concluída.
- [032 — Finalizar o mês corrente](032-finalize-current-month.md): substituída pela 034.
- [033 — Escolha da moeda da CoinGecko na inclusão de cripto](033-coingecko-coin-choice.md): concluída.
- [034 — Mês aberto ou fechado na linha do tempo](034-open-closed-months.md): concluída.
- [035 — Resgate fixo e classes existentes no rateio](035-redemption-and-known-classes.md): concluída.
- [036 — Altcoins como moeda base](036-altcoins-currency.md): concluída.
- [037 — Provedores de cotação em cadeia, com Yahoo, Binance e PTAX](037-quote-provider-chains.md): concluída.
- [038 — Gráficos para daltonismo, sem contorno, e card da atualização só no mês corrente](038-colorblind-charts.md): concluída.
- [039 — Prazo de liquidez do ativo](039-asset-liquidity.md): concluída.
- [040 — Inclusão pelo tipo, nome livre, renomear ativo, sem conta, e cor da diferença](040-simpler-position-entry.md): concluída.
- [041 — Histórico completo para a importação (passo pré-produção)](041-history-preparation.md): concluída.
- [042 — Backup dos dados: exportar e restaurar](042-data-backup.md): concluída.
- [043 — Formulário único da posição, lápis e lixeira na linha](043-position-form.md): concluída.
- [044 — Tabela de Posições enxuta, classes, expansão e filtros da esquerda para a direita](044-compact-positions-table.md): concluída.
- [045 — Página da posição com rateio discreto e configuração sem Excel](045-position-page-and-settings-cleanup.md): concluída.
- [046 — Histórico de execuções do mês e ilha do topo](046-run-history-and-nav-island.md): concluída.
- [047 — Fim da importação do Excel: dados só pelo backup em JSON](047-json-only-data.md): concluída.
- [048 — Metas padrão, cotações em Posições e abas com cadeado](048-default-targets-and-quotes-button.md): concluída.
- [049 — Limpeza do modelo: tabelas e status sem uso](049-model-cleanup.md): concluída.
- [050 — Login e dados por usuário](050-login-and-user-data.md): concluída.
- [051 — Cotações automáticas compartilhadas, à mão por usuário e só atualização automática](051-shared-automatic-quotes.md): concluída.
- [052 — Backup por usuário no novo modelo](052-per-user-backup.md): concluída.
- [053 — Cotações atualizadas por um job agendado, fora da navegação](053-scheduled-quote-sync.md): concluída; na produção, como função do Neon em `aws-us-east-1`, de hora em hora.
- [054 — Moeda sobre o total calculada e metas sem versões](054-derived-currency-and-single-target-plan.md): concluída; na produção desde 2026-10-04.
- [055 — Carteira vazia: incluir a primeira posição ou restaurar um backup](055-empty-portfolio-start.md): concluída; na produção desde 2026-10-04.
- [056 — Transações nas posições: base do mês, saldo inicial e correção sem cascata](056-position-transactions.md): concluída; na produção desde 2026-10-04.
- [057 — Formulário de movimentação e lápis só de atributos](057-movement-form-and-attribute-pencil.md): concluída; na produção desde 2026-10-04.
- [058 — Histórico e indicadores por movimentações](058-transaction-history-and-indicators.md): concluída; na produção desde 2026-10-04.
- [059 — Conta corrente e liquidação de títulos vencidos](059-cash-account-and-liquidation.md): concluída; na produção desde 2026-10-04.
- [060 — Renda fixa a percentual do CDI, cálculo bruto](060-cdi-fixed-income.md): implementação anterior concluída; suspensa pela 065 e retomada por ativo na 079.
- [061 — Tesouro Direto por quantidade e preço oficial](061-treasury-direct-quotes.md): na produção desde 2026-10-04; falta uma inclusão real gravada.
- [062 — Revisão mobile com referência no Safari do iPhone 16 Plus](062-iphone-mobile-review.md): emulação concluída e na produção desde 2026-10-04; falta o aparelho físico.
- [063 — Conferência de ticker entre consulta e salvamento](063-ticker-verification-during-save.md): concluída localmente; XRP entre processos, cotação atual na inclusão e histórico somente no job.
- [064 — Meta Selic informativa e atualização local das cotações](064-selic-and-dev-quotes.md): concluída localmente; taxa diária nas duas telas; o botão só de desenvolvimento saiu na 115.
- [065 — Renda fixa por movimentações manuais](065-manual-fixed-income.md): concluída; a pausa global foi substituída pela flag por ativo da 079.
- [066 — Inclusão e movimentação por etapas obrigatórias](066-guided-position-and-movement-dialogs.md): concluída localmente; protótipo validado antes da implementação, inclusão simplificada e prévia antes de registrar.
- [067 — Selic de cada competência no card do dólar](067-selic-per-month.md): concluída localmente; substitui o card próprio da 064, com histórico da meta.
- [068 — Classificação fixa da planilha e tipo do ativo](068-fixed-classification-and-asset-type.md): concluída localmente; listas dependentes, coluna, filtro e painel por tipo.
- [069 — Campo de data do design system e listas do diálogo de movimentação](069-date-picker-and-dialog-pickers.md): concluída localmente.
- [070 — Tesouro Direto com preço próprio e valor em reais](070-treasury-own-value.md): concluída localmente; catálogo carregado já na escolha do tipo.
- [071 — Backup convertido com movimentações](071-backup-with-movements.md): v2 com as regras de 2026-10-05 e o relatório do Inter, restaurada na carteira local; fora do Git.
- [072 — Branch dev e ferramentas só do desenvolvimento](072-dev-branch-and-local-tools.md): concluída localmente; inclui a causa do CSS corrompido no `pnpm dev`.
- [073 — Página da posição com valor aplicado, rendimento e nova ordem; trilha do topo](073-position-page-applied-value-and-nav-trail.md): concluída; na produção desde 2026-10-05.
- [074 — Configuração sem rolagem horizontal em telas estreitas](074-settings-narrow-width-overflow.md): concluída em 2026-10-05, na produção desde 2026-10-06; coluna da grade, matriz de renda fixa e prévia ajustadas de 320 a 430 px.
- [075 — Página da posição mais limpa, sem textos explicativos e com os meses da posição](075-position-page-cleanup-and-month-strip.md): concluída localmente em 2026-10-05; seções recolhidas, destaques no card da variação, períodos na variação mensal, sem conta corrente no formulário.
- [076 — Liquidação de posições](076-position-liquidation.md): concluída localmente em 2026-10-05; retirada total que preserva o histórico, rendimento com o realizado e backup v3 com as liquidações antigas.
- [077 — Topo ligado à posição, filtros do celular e abas sem arraste](077-header-trail-and-mobile-filters.md): concluída localmente em 2026-10-06; folha de filtros no celular e troca de aba só pelo toque (as setas do topo saíram na 078).
- [078 — Alocação por abas na Visão geral, virada com confirmação e gráficos de toque](078-overview-allocation-tabs-and-touch-charts.md): concluída localmente em 2026-10-06; gráfico e comprar e vender pela mesma aba, confirmação antes de criar o mês, indicação que some ao tirar o dedo, movimentações completas na posição.
- [079 — Rendimento automático como nos bancos, prefixado e filtros das movimentações](079-auto-income-prefixed-and-movement-filters.md): na produção desde 2026-10-06, inclusive no job do Neon; flag por ativo, rentabilidade em cada classificação, CDI diário × % e prefixado em base 252 com feriados, Prefixado nas subclasses e metas, filtros por tipo nas movimentações.
- [080 — Ações só na página da posição e ajustes do celular](080-position-actions-on-page-and-mobile-trims.md): na produção desde 2026-10-06; ações na página, remover com desfazer na tabela inclusive na última posição, prévia das metas oculta no celular, comprar e vender enxuto e filtro próprio do rendimento automático.
- [081 — Acesso por área e menu lateral](081-module-access-and-area-navigation.md): na produção desde 2026-10-07; concessões por área e papéis no servidor, barra lateral recolhível e hambúrguer só para quem tem mais de uma área.
- [082 — Gastos familiares: lançamentos, filtros, resumo e acerto](082-family-expenses-ledger.md): na produção desde 2026-10-07; tabela da planilha com saldo por pessoa, filtros combinados na URL e acerto em lote atômico.
- [083 — Parcelas e lançamentos mensais em Gastos familiares](083-family-expense-series.md): na produção desde 2026-10-07; séries geradas na criação e editáveis inteiras, com os acertados protegidos.
- [084 — Backup de Gastos familiares e carga inicial](084-family-expenses-backup-and-load.md): na produção desde 2026-10-07; arquivo próprio, conversão da planilha reconciliada e carga local na conta do dono.

- [085 — Ajustes da navegação e da lista de gastos familiares](085-family-ledger-and-navigation-polish.md): na produção desde 2026-10-07; abas centralizadas e discretas, lançamentos por mês sem checkboxes e filtros dependentes.

- [086 — Pessoa única e seleção de meses em Gastos familiares](086-family-person-and-month-selection.md): na produção desde 2026-10-07; badges alfabéticos de pessoa única, mês atual automático e alternância de meses únicos/múltiplos, sem quadro de saldo por pessoa.

- [087 — Organização dos gastos e reversão de acertos](087-family-ledger-layout-and-reopen.md): na produção desde 2026-10-07; cards antes dos filtros, menu compacto, indicadores sem pendências e reversão com Desfazer.

- [088 — Recebimentos](088-income-ledger.md): entradas, saídas e balanço do mês, gráfico Gastos × Poupado e holerites do mês, por concessão.
- [089 — Previdência](089-pension-pgbl-limit.md): limite de 12% do PGBL por ano-base, com os holerites de Recebimentos e os aportes das posições de previdência.
- [090 — Cores e linguagem visual compartilhadas](090-shared-visual-language.md): guia de estilos obrigatório, valores e formulários coerentes entre áreas, paleta acessível dos gráficos preservada; revisão de 2026-10-08: padrão dos cards e dos componentes core (`KpiCard`, `page-controls.ts`), só as tabelas com estilo próprio.
- [091 — Ano inteiro e controles compactos](091-family-person-first-and-year-strip.md): doze meses por ano na faixa de Gastos familiares, meses acima das pessoas (pedido de inversão retirado pelo usuário) e lista, cabeçalho e ícone compactos.
- [092 — Backup de Recebimentos e carga da planilha](092-income-backup-and-load.md): arquivo próprio e carga de 21 meses e 24 holerites; na produção, o usuário importa.
- [093 — Reservas na cotação de cripto](093-crypto-quote-fallbacks.md): nova tentativa na CoinGecko e Coinbase, Yahoo e Binance como reservas, por causa do 451 e dos tempos esgotados na região do job; pronta localmente, sem publicação.
- [094 — Horas do mês em Recebimentos](094-income-hours-model.md): tabela `income_hour_records` (horas declaradas, pagas e trabalhadas por tipo e mês, sem tela), backup de Recebimentos na versão 2 e arquivo de carga dos 11 holerites de 2026 com o 13º de junho; pronta localmente, sem publicação.
- [095 — Holerite tributável](095-payslip-taxable-flag.md): campo `taxable` em cada linha do holerite (checkbox no formulário, padrão pelo tipo), Previdência seguindo a marcação, bruto tributável no card Salário bruto e backup de Recebimentos na versão 3; pronta localmente, sem publicação.
- [096 — Seletor de competência com vários meses e átomos com tailwind-variants](096-shared-month-strip-and-variants.md): `YearMonthPicker` embaixo do título de Gastos familiares (anos, meses do ano, vários meses e "Ano todo"), faixa de Investimentos em `MonthStrip` (no celular, um botão com o mês que abre os anos e meses na folha, `MonthSheet`); `KpiCard`, `Badge`, filtros, botões do topo e as faixas em `tailwind-variants`.
- [097 — Marca de pendência do mês igual para todas as pessoas](097-family-pending-month-marker.md): em Gastos familiares, o ponto de atenção do mês considera os pendentes de qualquer pessoa e não muda ao trocar de pessoa; publicada em produção em 2026-10-09 pelo PR #1.
- [098 — Controle de horas extras em Recebimentos](098-overtime-control.md): aba Horas extras (`/recebimentos/horas-extras`) com cards, gráfico e a tabela dos meses; um formulário por mês (desde a [spec 105](105-receipt-with-paid-hours.md), só de declaração: a folha .xlsx em botão no topo preenche os campos, e os pagamentos aparecem só para ler); conciliação com a defasagem de um mês, regra única com os adicionais da CLT; backup de Recebimentos na versão 4. Análise das planilhas e respostas do usuário em [Análise das folhas de horas](../context/overtime-analysis.md); publicada em produção em 2026-10-09 pelo PR #1.
- [099 — Saídas negativas em Recebimentos](099-negative-expense-values.md): Cartão, PIX e VA/VR gasto aceitam valor negativo (estorno ou reembolso), com botão ± no formulário por causa do teclado do celular; migração troca o CHECK, o backup aceita o valor sem mudar a versão; entradas continuam sem negativo. Primeira fatia do [plano de leitura de documentos com IA](../context/document-ai-plan.md).
- [100 — Outras entradas em Recebimentos](100-income-other-entries.md): tabela `income_entries` (FGTS, reembolso, venda, presente, outro) que soma nas Entradas e fica fora do bruto, da Previdência e das horas extras; coluna Outras na tabela, lista no formulário do mês, backup na versão 5; o FGTS de novembro do Dev foi movido para cá. Fatia 2 do [plano](../context/document-ai-plan.md).
- [101 — Leitura do holerite em PDF](101-payslip-pdf-reading.md) (removida pela 143): botão "Ler holerite (PDF)" dentro do Novo recebimento (spec 105); o texto do PDF, sem dados pessoais, vai ao Gemini (plano pago) e volta como JSON conferido no código (valores no texto, totais, vias repetidas, adicional pelo valor pago); prévia no formulário do mês, sem duplicar o que já está lançado. Módulo genérico `documents` e tabela `document_extractions` (registro sem conteúdo e limite diário). Fatia 3 do [plano](../context/document-ai-plan.md).
- [102 — Horas extras pagas pelo holerite lido](102-payslip-overtime-hours.md): a sugestão de distribuição (hoje a aba "Horas extras pagas" do Novo recebimento, spec 105) sugere em que meses de trabalho entram as horas pagas (o mês anterior primeiro, depois os mais antigos), o usuário confere e grava; substitui o que o mesmo holerite tinha e transcreve as horas dele (valor exato da hora). Repasse de Recebimentos para Horas extras. Fatia 4 do plano.
- [103 — PDFs anexados aos meses de Recebimentos](103-income-document-attachments.md): o PDF lido é guardado no armazenamento privado (R2 em produção, disco no desenvolvimento), ligado ao mês ao salvar, aberto por uma rota autenticada, sem duplicar; backup na versão 6. Fatia 5 do plano.
- [104 — Fluxo de trabalho com IA e a skill `new-task`](104-ai-workflow-new-task.md): `/new-task` (e `$new-task` no Codex) conduz a tarefa do pedido à entrega; Superpowers e Codex como plugins de projeto, agent-browser opcional, contexto de entrada enxuto (`.ai/context/current-state.md`) e verificação proporcional; sem mudança no app.
- [105 — Novo recebimento com as horas extras pagas](105-receipt-with-paid-hours.md): "Novo mês" vira "Novo recebimento"; o PDF só se lê ali e preenche o dinheiro e a aba **Horas extras pagas**, gravados numa transação; excluir o recebimento leva as horas que ele pagou; Horas extras é só declaração (a folha `.xlsx` em botão no topo preenche os campos) e mostra os pagamentos só para ler; continua proibido pagar mês sem declaração. Horas que o holerite pagou além do declarado ficam num mês, marcadas como "além do declarado", e aparecem como "a mais" nas Horas extras. Revisa 098, 101 e 102.
- [106 — Redefinir a senha pelo e-mail (Resend)](106-password-reset-resend.md): "Esqueci minha senha" em `/entrar` (só aparece com `RESEND_API_KEY`), link de 1 hora e uso único para `/entrar/redefinir-senha`, nova senha digitada duas vezes, sessões encerradas na troca e cache da sessão desligado (revisa a 050); e-mail pelo SDK do Resend, com Resend de mentira nos testes; sem migração. Implementada e conferida localmente, na `dev` e sem publicação; o envio real funcionou com o e-mail da conta do Resend, e falta um domínio verificado para outras pessoas receberem.

- [107 — Lançar mês: entradas por holerite e por tipo](107-launch-month-flow.md): "Novo recebimento" vira "Lançar mês" (a área segue Recebimentos); o campo fixo "Salário líquido + extras" sai e cada holerite tem líquido e bruto; VA/VR e as outras entradas viram uma lista única com tipo (`MEAL_VOUCHER` novo), as saídas ficam como estão; escolher um mês já lançado traz os dados dele; migração em duas etapas com as colunas antigas guardadas sem uso e backup de Recebimentos na versão 7 (converte as versões 1 a 6). Implementada e conferida localmente em 2026-11-05 (revisão do Codex incluída), na `dev` e sem publicação.

- [108 — Node pelo mise, RTK e Context7](108-node-rtk-context7.md): concluída; Node 24.20.0 pelo mise corrigido, Context7 consultado nos dois CLIs e RTK 1.1.0 configurado sem duplicação. Reescrita automática verificada no Claude e no Codex, após o usuário confiar no hook. Preserva o fluxo da 104; sem mudança no app.
- [109 — MCP somente leitura do aplicativo](109-mcp-read-only.md): o Claude se conecta aos dados do app por MCP (`POST /api/mcp`, Streamable HTTP sem estado) com OAuth 2.1 (código + PKCE S256, registro dinâmico restrito ao claude.ai e ao localhost, tokens opacos só como hash, renovação que gira e reuso que revoga); tela de consentimento `/autorizar`, painel "Conexões com o Claude" em Configuração e troca de senha que desconecta. Ferramentas só de leitura: `listar_tabelas`, `consultar_tabela`, `agregar_tabela`, `visao_geral_investimentos`, `alocacao_vs_metas`; todas as tabelas do usuário nas áreas dele, menos login, senhas, concessões, arquivos e dados de outros. Migração com três tabelas `mcp_*`, fora do backup. Implementada e conferida localmente em 2026-11-09, na `dev` e sem publicação.

- [109 — Economia de tokens no fluxo de IA](109-ai-token-economy.md): diagnóstico do gasto da tarefa 107 (contexto relido a cada chamada), regras de fases com a spec como retomada, subagente de contexto limpo para saída longa, brainstorming só com dúvida real, contexto fixo (conectores) e decisão de não adotar o Graphify agora, com piloto descrito. Só documentação. (O número 109 foi usado duas vezes, por duas specs sem relação; os arquivos mantêm os nomes para não quebrar os links.)
- [110 — Navegação por grupos na barra lateral](110-sidebar-groups-navigation.md): as abas do topo saem e a barra lateral vira uma árvore para todo usuário: Investimentos (Visão geral, Posições, Previdência com a concessão `PENSION`), Gastos familiares e Recebimentos (Visão geral, Horas extras); clicar no grupo cai na Visão geral e só o grupo atual fica aberto; Configuração no rodapé; trilha "Investimentos › Posições › Porquinho" no topo de Investimentos no lugar das abas e da pílula; barra recolhida mostra os ícones das telas do grupo aberto. URLs e permissões não mudam. Implementada e conferida localmente em 2026-11-09, na `dev` e sem publicação.
- [111 — MCP com escrita](111-mcp-write.md): o Claude passa a lançar e alterar dados pelo MCP. Escopos `leitura` e `escrita` escolhidos na tela `/autorizar` (conexões atuais seguem de leitura), 27 ferramentas que reaproveitam a camada `application/` do app (mesmas regras das telas), duas etapas com código assinado no que apaga, antes/depois em cada gravação, auditoria em log e sem `desfazer` (os tokens do app são memória da instância). Sem migração nem mudança no backup. **As três fases feitas, conferidas e no ar desde 2026-11-11 (PR #5, sem migração): base + Investimentos (13 ferramentas), Gastos familiares (9) e Recebimentos com horas extras (5), as duas últimas com a concessão da área conferida em toda chamada.** A revisão do Codex foi rodada (3 achados, corrigidos); falta o teste do usuário com o Claude real.
- [112 — Configuração por seções e backup único](112-settings-sections-and-unified-backup.md): a Configuração abre em duas abas centralizadas no topo, Geral (a principal: Backup dos dados com o histórico de importações, Conexões com o Claude e Conta) e Investimentos (metas da carteira); os três backups viram um só, onde o usuário marca as áreas a exportar num arquivo `meu-portfolio-backup-completo` (envelope sobre os três formatos atuais) ou a restaurar, também de arquivos antigos de uma área; saem os botões "Backup" de Gastos familiares e Recebimentos. Regras de horas extras e pessoas ficam onde estão. Sem migração e sem mudar os formatos por área. Implementada e conferida localmente em 2026-11-16, na `dev`, sem publicação.
- [113 — Custo em dólar e rendimento em dólar](113-usd-cost-and-dollar-return.md): nas posições cotadas em dólar (ETFs e ações dos EUA), `position_transactions` ganha `amountUsd`, `exchangeRateBrl` e a origem de cada um (informado ou estimado), com fallback pelo dólar diário (`daily_quotes`) nos registros antigos; o card "Rendimento" abre o detalhamento em dólar (rendimento do ativo em US$, efeito cambial, total em R$, realizado à parte, câmbio médio e atual), no padrão do "Melhor e pior mês". Formulário e MCP pedem o US$ e mostram o câmbio usado. Migração aditiva; `pnpm usd:history` completa o dólar diário e corrige o histórico (dry-run primeiro). **No ar desde 2026-11-16 (PR #6, com a migração) e histórico real dos ETFs corrigido no mesmo dia; falta o usuário conferir o card.**
- [114 — Calculadora CLT × PJ](114-clt-pj-calculator.md): grupo novo "Ferramentas" na barra lateral com a área "CLT × PJ" (`/clt-pj`, sem concessão): o usuário preenche uma proposta CLT ou PJ e vê a equivalente em três prazos (até 1 ano, 1 ano e 5 anos), no bolso ou com os direitos acumulados (13º, férias com 1/3, FGTS e saque-aniversário), com benefícios dos dois lados e PJ no Simples (Fator R) ou com alíquota livre. Domínio, tela e navegação feitas e conferidas em 2026-11-17, na `dev`, sem publicação. Os campos ficam num rascunho no navegador (`localStorage`); as comparações salvas por nome no banco foram canceladas pelo usuário, sem migração.
- [115 — Sem o botão "Atualizar cotações (dev)"](115-no-dev-quote-button.md): saem o botão da Visão geral e das Cotações, a rota `/api/quotes/dev-sync` e `devToolsEnabled()`; a `dev` fica igual à produção, e as cotações seguem só do job (`pnpm quotes:sync` no banco local). Sem migração. Implementada e conferida localmente em 2026-11-17, na `dev`, sem publicação.
- [116 — Botão "Ajustes" padrão e metas da carteira em modal na Visão geral](116-adjustments-button-and-target-modal.md): `AdjustmentsButton` (texto "Ajustes" e ícone iguais) em todas as telas com ajustes (Visão geral, Horas extras, que perde o "Regras", e CLT × PJ); as metas da carteira saem da Configuração para um modal na Visão geral (`/?ajustes=1`, carregado ao abrir); a Configuração fica uma página só, com backup, conexões com o Claude, histórico e conta (Sair), sem abas; `/configuracao?secao=investimentos` redireciona. Sem migração. Implementada e conferida localmente em 2026-11-17, na `dev`, sem publicação.
- [117 — Correções da revisão de Investimentos](117-investments-review-fixes.md): trava por competência nas gravações e no job de CDI, lote do MCP sequencial, CHECK nas tabelas de Investimentos, desfazer no banco (`portfolio_undo_entries`), erros que propagam, dinheiro em texto no MCP, fuso de São Paulo para "hoje" e o mês corrente, leitura única da home; implementada e conferida localmente em 2026-11-18, na `dev`, código no commit `bedf492`, sem publicação (duas migrações e o job do Neon dependem de aprovação).
- [118 — Auditoria de segurança e fluxo compartilhado](118-security-audit-and-agent-workflow.md): diretrizes integradas e auditoria estática standard encerrada em 2026-11-18, incluindo Investimentos após a 117; relatórios externos e validações dinâmicas/externas pendentes, sem correções do app ou publicação.
- [119 — Auditoria das demais áreas](119-areas-audit.md): desempenho medido por tela, código legado, documentação desatualizada, cálculos e o mapa de como as áreas se relacionam; corrige o relógio de São Paulo nas áreas pessoais (`currentCompetence`, `localToday`), o `pnpm check` vermelho, dez exports sem uso e os documentos; as mudanças de acesso, desempenho e estrutura ficam numa tabela de decisões para o usuário. Fases 1 e 2 e as decisões 1 e 3 (concessões lidas uma vez por pedido; Recebimentos e Previdência leem só o que usam) conferidas localmente em 2026-11-18, na `dev`, sem commit nem publicação; sem migração.
- [120 — Saúde: Remédios](120-health-medications.md): grupo "Saúde" na barra lateral com a área "Remédios" (`/remedios`, módulo `HEALTH`): remédios com dose padrão e unidade, registro de dose em dois toques (motivo opcional, data e hora ajustáveis), histórico por dia, cards e gráfico por dia ou mês; no backup único (`meu-portfolio-saude`) e no MCP (resumo, cadastro, registro em lote, correção e exclusão). As seis fases feitas e conferidas localmente (2026-11-25 e 2026-12-07), no ar desde 2026-12-07; o histórico do WhatsApp entra depois pelo MCP.
- [121 — Áreas opcionais, ligadas pelo próprio usuário na Configuração](121-optional-areas.md): seção "Áreas" na Configuração com um interruptor por área (Investimentos, Previdência, Gastos familiares, Recebimentos, Saúde, CLT × PJ); `module_grants` vira "áreas ligadas pelo usuário" (`INVESTMENTS` e `CLT_PJ` novos, carga para quem já existe), conta nova nasce com Investimentos e CLT × PJ; desligar esconde e dá 404 sem apagar dados; o servidor passa a conferir também Investimentos (`getPortfolioDb`). No ar desde 2026-12-07.
- [122 — Telas que se atualizam sozinhas](122-live-refresh.md): marca de mudança por usuário (`user_change_marks`, gatilhos no banco), `GET /api/live` e `LiveRefresh` no `AppFrame` (consulta a cada 15 s e ao voltar o foco, `router.refresh()`, adia com diálogo aberto); sem WebSocket (a consulta leve basta) e sem puxar para atualizar. No ar desde 2026-12-07.
- [123 — Previdência: renda tributável pelo mês em que é recebida](123-pension-receipt-year.md): a renda tributável do ano passa a ser a recebida no ano (salário recebido no mês seguinte ao registro: os de dez a nov, recebidos de jan a dez), em vez do início do holerite; aviso quando falta o holerite de dez do ano anterior. No ar desde 2026-12-07.

As specs 088 a 092 foram feitas em 2026-10-07 (a 090 e a 091 começadas por
outro agente em paralelo) e conferidas juntas: lint, tipos, 78 testes
unitários, integração de Gastos familiares (10) e de Recebimentos (8), e2e das
três áreas nos três perfis e o build de produção.

As specs 063 a 073 são revisões posteriores de 2026-10-04 e 2026-10-05, no
`main` e na produção desde 2026-10-05 ([Produção](../context/production.md)).
As specs 074 a 078 estão no `main` e na produção desde 2026-10-06
(deploy `<id-do-deploy>`).
As specs 079 e 080 foram publicadas em 2026-10-06 com o commit `e2fa3c3`
(deploy `<id-do-deploy>`), seguido do deployment 4 da função
`quotesync` do Neon ([Produção](../context/production.md)).

As specs 081 a 087 (áreas e Gastos familiares, sob Finanças) foram feitas em
2026-10-07 a partir do [prompt de continuidade](../context/gastos-familia-prompt.md)
e publicadas no mesmo dia com os commits `1249ee4` e `341786b` (deploy
`<id-do-deploy>`), com a carga dos 494 lançamentos na conta
do dono ([Produção](../context/production.md)).

Conferência conjunta das specs 063 a 072, em 2026-10-05:

- `pnpm check`, 30 testes unitários e o build de produção, numa pasta `.next-*`
  separada, passaram;
- a suíte e2e completa, sobre o `pnpm dev` local (Chrome, Android e Safari do
  iPhone): 329 aprovados, 22 pulados por falta de mês aberto ou de dado, e 4
  falhas corrigidas e repetidas com sucesso:
  - o teste antigo que proibia qualquer botão "Atualizar cotações" passou a
    ignorar o botão "(dev)";
  - o teste novo do Tesouro, instável no WebKit, passou a esperar o campo de
    preço.

As specs 010 a 017 formam a reestruturação da UX pedida pelo usuário. O
propósito, as restrições e as regras de cálculo comuns a elas estão em
[Reestruturação da UX](../context/ux-restructure.md). A ordem de execução
acordada está registrada lá, e não segue a numeração: depois da 012 vem a
015, depois a 013, a 017 e a 014.

Cada spec deve preservar o problema, objetivo, requisitos,
restrições, comportamento esperado, decisões tomadas, referências
arquiteturais e estado de implementação, quando aplicável.

Cada spec recebe um número sequencial e registra seu estado. Novas specs
devem ser criadas somente quando a fatia correspondente estiver definida.

Referencie descobertas de `../context/` e documentação de `../../docs/`
quando forem relevantes. Ao consolidar um assunto, mantenha uma
fonte principal e atualize as referências anteriores.
- [124 — Investimentos: aba Projeção do patrimônio](124-wealth-projection.md): no ar desde 2026-12-07.
- [125 — Velocidade percebida](125-perceived-speed.md): skeleton (`loading.tsx`) nas telas, gráficos sob demanda, remoção do `date-fns` e timeout no R2; no ar desde 2026-12-07; sem migração.
- [126 — Visão geral: rendimento da carteira](126-overview-returns.md): no ar desde 2026-12-07.
- [127 — MCP: Previdência e Projeção](127-mcp-pension-and-projection.md): `resumo_previdencia` e `projecao_patrimonio`, só leitura, com o mesmo cálculo das telas; no ar desde 2026-12-08; sem migração.
- [128 — Celular: campos num padrão só e gráficos sem seleção de texto](128-mobile-fields-and-charts.md): campo e moldura de gráfico únicos; no ar desde 2026-12-08; sem migração.
- [129 — Barra lateral, Renda e horas pagas a mais](129-navigation-cash-flow-and-overtime.md): áreas abrem e fecham sem navegar; Recebimentos vira Renda (Entradas e saídas, Horas extras e Gastos familiares), com um formulário só para lançar o mês, e as horas adiantadas ou sem mês aparecem; no ar desde 2026-12-08; sem migração.
- [130 — Nome e ícone do app: Prumo](130-app-name-and-icon.md): no ar desde 2026-12-08; sem migração.
- [131 — Holerite guardado linha a linha, no app e no MCP](131-payslip-lines.md): no ar desde 2026-12-08; com migração e backup de Recebimentos v8.
- [132 — Celular: textos maiores e campos do mês empilhados](132-mobile-type-scale.md): no ar desde 2026-12-09; sem migração.
- [133 — Celular: puxar para atualizar](133-pull-to-refresh.md): no ar desde 2026-12-09; sem migração.
- [134 — MCP: conexão pelo ChatGPT](134-mcp-chatgpt.md): retornos do ChatGPT no registro, registro tolerante, `offline_access`, `securitySchemes` por ferramenta, `400` para a revisão 2026-07-28 do protocolo (o cliente volta ao `initialize`) e textos para qualquer assistente; sem migração; no ar desde 2026-12-10; falta o teste com o ChatGPT real.
- [135 — Calculadora de dieta](135-diet-calculator.md): ferramenta em Ferramentas (`/calculadora-dieta`, concessão `DIET_CALCULATOR`) que traz a tela de metas do NutrIA: Mifflin–St Jeor, fatores de atividade, meta por objetivo, proteína e gordura por g/kg e carboidrato que fecha a meta, com o indicador "X de Y kcal" e melhorias pequenas; sem banco (rascunho no navegador, por conta); com migração (`diet_calculator_area`); no ar desde 2026-12-13.
- [136 — Nome Prumo nas referências, conexão só pelo endereço e átomos iguais no celular](136-prumo-references-and-atoms.md): MCP `prumo`, backups `prumo-*` (aceitando os `meu-portfolio-*`), painel de conexões só com o endereço, YTD marcado, seletores no `Segmented` e selos no `Badge`; sem migração; no ar desde 2026-12-13.
- [137 — Saúde: Dieta](137-health-diet.md): área Dieta em Saúde (`/dieta`, concessão `DIET`): o check-in é o pai (período até o próximo, com fotos do começo e do fim, dietas, eventos e o relato no formato do profissional); Visão geral com período e gráficos alinhados, Check-ins (tabela com filtros e a página do check-in) e Comparação; dietas com macros por item e fonte; importação `pnpm diet:import`; com migrações (`health_diet`, `diet_check_in_report`); no ar desde 2026-12-13, com o histórico importado na produção; falta a revisão independente.
- [138 — Backup único com as fotos e os PDFs](138-backup-with-files.md): o backup com arquivos é um `.zip` (`backup.json` + fotos da Dieta, PDFs das dietas e holerites) montado no navegador; importar guarda antes o que falta na conta; caminho no armazenamento refeito para o dono, inclusive em Renda; as 51 ferramentas do MCP com teste. No ar desde 2026-12-13
- [139 — Dieta: cadastro de alimentos com uma fonte só](139-diet-food-catalog.md): `diet_foods` e `diet_item_foods`, calorias calculadas no servidor pelo cadastro, número de tabela digitado recusado, `salvar_alimento_dieta` no MCP, backup da Dieta v2 e `diet:import --so-macros`; com migração (`diet_foods`); no ar desde 2026-12-13.
- [140 — Visão geral: histórico com meses faltando e início do período por conta](140-sparse-history-and-period-start.md): comparar com a competência anterior mais próxima, rendimento atravessando buracos marcado como aproximado e início de "Tudo" por conta (`target_plans.period_start`); no ar desde 2026-12-15; com migração (`target_plan_period_start`).
- [141 — Fechamento e criação automáticos da competência](141-automatic-month-close.md): o job fecha o mês pelo último dia (última cotação até o último dia, rendimento até o fim do mês) e cria o seguinte; a abertura do app faz o mesmo se o job não rodou; aviso com OK em Investimentos; mês reaberto não é fechado de novo; com migração (`month_auto_close`); primeiro caso no padrão de camadas da 142; implementada na `dev` em 2026-12-16, sem publicação.
- [142 — Estudo: arquitetura em camadas e portas para dependências externas](142-clean-architecture-study.md): padrão do `node-nest-forum-api` sem Nest (casos de uso, portas, adaptadores, `Either`, repositórios em memória, funções-fábrica) para todo código novo; `CHECK` ficam; só Postgres; F0, F1, F2, F4, F4b, F5 e F7 feitas (gravações de todas as áreas; agregados, lista observada, eventos de domínio e o assinante de notificações em 2026-12-21), F3 (GitHub Actions) no ar; backups, OAuth e leituras ficam como adaptadores (decisão registrada).
- [143 — Sem IA dentro do app, apagar foto na tela e paridade MCP × telas](143-no-in-app-ai-photo-delete-mcp-parity.md): o app deixa de chamar o Gemini (código removido, padrão desacoplado guardado como referência; o holerite em PDF só se anexa); apagar foto avulsa da Dieta na tela e `salvar_foto_dieta` no MCP; tabela de paridade; toda ação da Dieta que só o MCP fazia ganha tela (editar check-in, evento, dieta, fase, ajuste e foto; apagar dieta, fase, evento, ajuste); implementada na `dev` local em 2026-12-21, sem publicação.
- [144 — Saúde: Treinos](144-health-training-garmin.md): gasto e treinos vindos da Garmin, sincronizados uma vez por dia no Mac, cruzados com a Dieta; implementada na `dev` local em 2026-12-21, sem publicação.
- [145 — Backup: arquivo incompleto recusado, grupos dentro da área e escolha das fotos e dos PDFs](145-backup-groups-and-files-choice.md): recusa o arquivo sem uma das tabelas; exporta e importa só uma parte de Investimentos, Renda ou Dieta, e com ou sem fotos e PDFs; implementada em 2026-12-21, sem publicação.
- [146 — Dieta: fotos e PDFs pelo MCP](146-diet-files-through-mcp.md): `enviar_foto_dieta` e `enviar_pdf_dieta` (anexo do ChatGPT, envio direto com código de 15 minutos ou link da tela); fotos num check-in já salvo e troca do arquivo, remover só o PDF e apagar alimento sem uso, nas telas e no MCP; no ar desde 2026-12-22; o anexo do ChatGPT, recusado pelo host, foi corrigido em 2026-12-23 e falta o teste real.
- [147 — Saúde: Recuperação, zonas cardíacas e passos](147-health-recovery-and-heart-zones.md): sono, HRV, frequência em repouso, Body Battery e estresse da Garmin numa tela só; tempo em cada zona e passos em Treinos; com migração (`health_recovery`); aprovada para publicação em 2026-12-23.
- [148 — MCP: o que ainda só dava para fazer ou ver na tela](148-mcp-full-parity.md): onze ferramentas para o que só a tela fazia ou calculava (Renda, Horas extras, metas, posição, Tesouro, calculadoras, PDF do holerite e folha `.xlsx`) e um teste de paridade; implementada em 2026-12-22, sem publicação.
