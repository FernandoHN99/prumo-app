# 148. MCP: o que ainda só dava para fazer ou ver na tela

Estado: **implementada em 2026-12-22, na `dev` local** (plano e merge aprovados pelo usuário no mesmo dia). Sem publicação.

Origem: pedido do usuário (2026-12-22): varrer o aplicativo, achar o que só se faz à mão na tela e implementar no MCP. Continua a conferência da
[143](143-no-in-app-ai-photo-delete-mcp-parity.md), que não registrou as lacunas abaixo, e a [146](146-diet-files-through-mcp.md) (fotos e PDFs da Dieta,
em outro worktree).

## Fatos observados

Leitura do código em 2026-12-22: ações de `src/app/actions/`, rotas de `src/app/api/`, páginas e ferramentas de `src/modules/mcp/application/`.

### Só a tela faz (gravação)

| Área | Ação | Por que o MCP não faz |
|---|---|---|
| Horas extras | Trocar o tipo de um dia da folha (útil, feriado...) | `salvar_hora_extra` omite `dayTypes` |
| Horas extras | Importar a folha `.xlsx` | não há ferramenta |
| Renda | Anexar o PDF do holerite a um mês | não há ferramenta |
| Renda | Remover só o PDF de um mês | `salvar_mes_recebimento` não aceita `removeDocumentIds` |
| Investimentos | Criar as metas padrão quando não há plano | `salvar_metas_alocacao` só altera um plano que existe |

### Só a tela mostra (cálculo)

| Tela | O que falta no MCP |
|---|---|
| Página da posição | histórico, resultado, rendimento em dólar e rendimento automático com a projeção |
| Horas extras | conciliação: horas em aberto, valor estimado, prazo e situação de cada mês |
| Renda | totais, médias e balanço do ano (hoje só somando tabelas) |
| Inclusão de título do Tesouro | a lista de títulos: `verificar_ticker` exige já saber o símbolo |
| CLT × PJ e Calculadora de dieta | nada exposto |

### Descrição desatualizada

`salvar_mes_recebimento` cita só `MEAL_VOUCHER` e `OTHER` nas entradas; o esquema aceita também `FGTS_BIRTHDAY`, `REIMBURSEMENT`, `SALE` e `GIFT`.

### Já coberto

Remédios e Gastos familiares: toda gravação da tela tem ferramenta, menos o desfazer. As demais gravações de Investimentos e Renda, idem. Previdência,
Projeção e Treinos: leitura coberta (Treinos não tem gravação na tela). Dieta: a 146 fecha o que faltava.

## Decisões

- **Continuam só na tela**, pelas decisões da [111](111-mcp-write.md) e da 143: ligar e desligar áreas, conexões, senha e conta, exportar e importar backup,
  desfazer e avisos. Um assistente não deve ampliar o próprio acesso nem substituir uma área inteira. O histórico de execuções das cotações também fica fora.
- As ferramentas chamam a mesma camada `application/` das telas. Nenhuma regra nova, migração ou dependência.
- Cada ferramenta exige a área ligada, inclusive `CLT_PJ` e `DIET_CALCULATOR`.
- Arquivos usam o mecanismo da 146 (anexo do ChatGPT, envio direto com código, link da tela), sem um segundo caminho.

## Plano

**Fase 1, sem depender de outro worktree**

1. `corrigir_dias_folha`: troca o tipo dos dias e recalcula as horas do mês pela folha.
2. `apagar_pdf_holerite`: duas etapas; o mês, os holerites e a transcrição ficam.
3. `criar_metas_padrao`: só quando não há plano ativo.
4. Leituras: `detalhe_posicao`, `resumo_horas_extras`, `resumo_renda` e `listar_titulos_tesouro`.
5. Cálculos sem gravação: `calcular_clt_pj` e `calcular_dieta`. A leitura do formulário sai de `ui/` para ser usada pelos dois lados.
6. Descrição das entradas da Renda e instruções do servidor.
7. Teste que lista as ações da tela e exige, para cada uma, a ferramenta equivalente ou o motivo de ficar de fora.

**Fase 2, depois do merge da 146 na `dev`**

8. `enviar_pdf_holerite`: guarda e liga o PDF a um mês já lançado (até 2 MB, como na tela).
9. `importar_folha_horas`: prévia e gravação da folha `.xlsx`, em duas etapas.

## Fase 1: como ficou

| Ferramenta | Acesso | Onde |
|---|---|---|
| `corrigir_dias_folha` | escrita | `write-tools-income.ts` e o caso de uso `changeDayTypes` |
| `apagar_pdf_holerite` | escrita, duas etapas | `write-tools-income.ts` e o caso de uso `removeDocument` |
| `criar_metas_padrao` | escrita | `write-tools-investments.ts` (`ensureDefaultTargetPlan`) |
| `detalhe_posicao`, `listar_titulos_tesouro` | leitura | `position-tools.ts` |
| `resumo_renda`, `resumo_horas_extras` | leitura | `income-tools.ts` |
| `calcular_clt_pj`, `calcular_dieta` | leitura | `calculator-tools.ts` |

- `corrigir_dias_folha` faz o que o formulário faz ao trocar um dia: as horas do mês passam a ser as da folha, e as digitadas à mão por cima dela se perdem.
  A descrição avisa.
- O formulário do CLT × PJ foi de `ui/` para `src/modules/compensation/application/form-model.ts`: o MCP preenche os mesmos campos da tela e usa a mesma
  leitura. As faixas dos ajustes da dieta foram para o domínio (`COEFFICIENT_LIMITS`).
- `tests/unit/mcp-screen-parity.test.ts` quebra quando surge uma ação ou rota de gravação sem ferramenta nem motivo registrado. Já acusou as duas ações
  novas da 146.

## Fase 2: como ficou

- `enviar_pdf_holerite`: guarda o PDF (até 2 MB, conferido pelos bytes) e o liga a um mês já lançado. O mesmo PDF não entra duas vezes nem passa de um mês
  para outro.
- `importar_folha_horas`: um arquivo por chamada (até 3 MB). A primeira etapa lê e mostra; a segunda recebe **o mesmo arquivo de novo** e grava. O código é um
  `UploadGrant` com o resumo SHA-256 do arquivo, da prévia e do que está gravado nos meses (tipos, compensadas e dias): se algo mudar, é recusado. A conferência e a
  gravação ficam na mesma transação, com os meses travados. Não usa a confirmação comum das
  ferramentas porque ela cobre os argumentos, e o endereço do anexo muda a cada chamada.
- Os três caminhos de envio são os da 146. O que era só da Dieta foi para `file-kit.ts`, usado pelas quatro ferramentas; a rota continua sendo
  `PUT /api/mcp/arquivos`.

## Revisão independente

Somente leitura, em 2026-12-22: nenhum vazamento entre usuários nem falha de concessão; nove achados de números e textos, todos corrigidos. Os principais:
`resumo_renda` devolvia zero no que não foi lançado (a regra agora é uma só, `columnValue`, para a tela e o MCP); `detalhe_posicao` omitia transferências
internas, saldo inicial e o valor em dólar de posição sem movimentação; `corrigir_dias_folha` trocava as horas digitadas à mão mesmo sem mudar nenhum dia.

Limite mantido, igual ao da tela: se o armazenamento falhar ao apagar um PDF, a falha só vai para o log.

Revisão independente da fase 2 (somente leitura): o carimbo só via a soma das horas, havia uma janela entre conferir e gravar, a importação não devolvia o
antes e o depois, pedir as instruções renovava o prazo do código e faltavam testes de conexão, revogação e área no `PUT`. Tudo corrigido. Limites aceitos:

- dentro dos 15 minutos o código de envio pode ser repetido (o do holerite aceita outro PDF para o mesmo mês); só vale para a própria conexão, que já grava;
- o leitor de `.xlsx` limita o arquivo compactado, não o tamanho depois de aberto. A tela já era assim; a proteção cabe em `overtime-xlsx.ts`, para as duas.

## Verificação (2026-12-22)

- `pnpm check`; 526 unitários; integração no schema `teste` (193 passam, 3 pulados por dependerem de arquivos privados), com área desligada, só leitura, dado de outro usuário, conexão alheia ou revogada,
  duas etapas e confirmações simultâneas.
- E2e de CLT × PJ, Renda e Horas extras com os dados locais, sem gravar (contagem das tabelas igual antes e depois), e da Calculadora de dieta no schema
  `teste`. Uma falha em Horas extras no celular: a página rola 1 px para o lado. **Já acontece na `dev`**, sem este código.
- **Não rodado:** o envio com um assistente real (Claude e ChatGPT).
