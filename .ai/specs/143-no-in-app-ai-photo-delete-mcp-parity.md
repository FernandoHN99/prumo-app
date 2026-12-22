# 143 — Sem IA dentro do app, apagar foto na tela e paridade entre o MCP e as telas

Estado: **aprovado em 2026-12-21**; as quatro partes implementadas na `dev` local, sem commit nem publicação. Na parte 4
o usuário pediu "todas" as ações da Dieta que só o MCP fazia.
Origem: pedido do usuário em 2026-12-21. (1) Tirar a chamada à API do Gemini: com o MCP, o usuário faz tudo pelo
assistente dele, e ter pensado a leitura de holerite por IA dentro do app foi um equívoco. Decisão: apagar o código,
mas **guardar o padrão desacoplado como referência** (abaixo), caso um dia valha repetir. (2) Não dá para apagar uma
foto avulsa da Dieta na tela (só o check-in inteiro, com as fotos), embora o MCP apague. (3) Conferir se cada
ferramenta do MCP tem a função equivalente nas telas e vice-versa.

## Decisões

- **O app não chama IA.** Não há provedor, chave, limite diário nem texto de documento saindo para terceiros. A IA
  trabalha por fora, pelo MCP, com o consentimento OAuth de sempre, e só grava pelas ferramentas de escrita.
- **Removido:** `src/modules/documents` (extrator, provedor, log `extraction-log`, `pdf-text`), o adaptador
  `ai/gemini.ts`, `readPayslipPdf`, a prévia (`payslip-document.ts`, `payslip-merge.ts`, `payslip-apply.ts`), o relatório
  "Lido do PDF", a sugestão de distribuição das horas pagas (`allocatePayslipHours`), o script `documents:check`, o
  Gemini falso (`fake-gemini.mjs`, serviço `gemini` do `compose.yaml`, configurações do `.claude/launch.json`), as
  variáveis `GEMINI_*` e `AI_*`, a dependência `unpdf`, os testes e o e2e da leitura.
- **Mantido:** o armazenamento privado de arquivos (`FileStorage`, spec 103), `redaction.ts` (limpa identificadores
  dos textos do holerite linha a linha antes de gravar), a transcrição do holerite (`income_payslip_statements`,
  spec 131, gravada pelo MCP `salvar_holerite_detalhado`) e o painel das horas pagas, que agora parte do que o
  recebimento já tem registrado.
- **Anexar o PDF do holerite continua possível**, sem leitura: o botão virou "Anexar holerite (PDF)" e a rota
  `POST /api/recebimentos/holerite` só valida (`%PDF-`, até 2 MB), guarda e devolve o documento, que entra ao salvar.
- **A tabela `document_extractions` fica** (só o registro antigo, sem uso): apagá-la é migração em produção e pode ir
  junto da próxima. Fora de todos os backups e das tabelas do MCP, como antes.
- **Na Vercel**, `GEMINI_API_KEY`, `GEMINI_MODEL` e `AI_DAILY_LIMIT` podem ser removidas depois do deploy desta
  spec (alteração em produção: o usuário decide; o app já não as lê).

## Padrão de referência (para uma IA dentro do app, se um dia voltar)

O código saiu, mas a estrutura vale e está no histórico do Git (último commit com ele: o anterior ao desta spec).

- **Porta no domínio, adaptador na infraestrutura.** `DocumentExtractor { provider; model; extract({ instructions,
  text, schema }) → { data, provider, model } }`, com `ExtractionError` de códigos estáveis (`NOT_CONFIGURED`,
  `LIMIT_REACHED`, `UNREADABLE_DOCUMENT`, `UNSAFE_TEXT`, `RATE_LIMITED`, `TIMEOUT`, `PROVIDER_ERROR`,
  `BAD_RESPONSE`). O provedor (Gemini, em `infrastructure/ai/gemini.ts`) era escolhido por `AI_PROVIDER` numa função
  `getDocumentExtractor(env)`; nenhuma regra de documento importava o Gemini.
- **A IA só transcreve.** Schema zod por tipo de documento (de onde sai o schema JSON do modelo), instruções em
  português, resposta tratada como não confiável; classificar, calcular, conferir contra os totais e validar eram do
  domínio, e quem gravava era a ação do usuário depois da revisão. O modelo não tinha ferramentas.
- **Privacidade primeiro, falhando fechado.** PDF → texto → redação por tipo de documento (nome, matrícula, banco) +
  padrões comuns (CPF, conta, e-mail, telefone) → se ainda sobra identificador, recusa (`UNSAFE_TEXT`) em vez de enviar.
  O registro das chamadas guardava só tipo, provedor, modelo, tamanhos, duração e código de erro, nunca o conteúdo, e
  dava o limite diário (`AI_DAILY_LIMIT`).
- **Lições do provedor real:** o schema enviado não pode levar `maxLength`, `minLength` nem `maxItems` (a API recusa
  com 400); `GEMINI_MODEL` aceitava uma lista (o seguinte tenta se um está sem capacidade ou sem cota); a chave vai no
  header, nunca na URL; plano gratuito pode servir o texto ao treino do provedor, e documento de saúde exige plano pago.
- **Teste sem rede:** um servidor falso do provedor (`fake-gemini.mjs`) e um PDF inventado (`tests/support/pdf.ts`).
- Os documentos antigos: [Leitura de documentos com IA](../context/document-ai-plan.md) e as specs
  [101](101-payslip-pdf-reading.md), [102](102-payslip-overtime-hours.md) e [105](105-receipt-with-paid-hours.md),
  agora históricas nesse ponto.

## Plano

1. **IA fora do app** — feito (ver "Decisões").
2. **Foto da Dieta** — feito: lixeira no visualizador de fotos (confirmação dentro dele, apaga só aquela foto e o arquivo,
   sem desfazer) e `salvar_foto_dieta` no MCP (data, pose, jejum, check-in e observação; sem arquivo).
3. **Paridade MCP × telas** — conferida por leitura do código (fatos observados, 2026-12-21):
   - **Investimentos, Gastos familiares, Saúde (Remédios), Renda e Horas extras:** toda ação das telas tem ferramenta
     de escrita no MCP e vice-versa. Só nas telas, por desenho: desfazer, aviso de virada de mês, ligar/desligar áreas,
     revogar conexão, histórico de cotações, backup, e enviar/anexar arquivos (fotos, PDFs, folha `.xlsx`).
   - **Efeito desta spec em Renda:** a transcrição do holerite linha a linha (spec 131) já só nascia da leitura do PDF
     pela IA; agora só se cria pelo MCP (`salvar_holerite_detalhado`), e a tela mostra e remove.
   - **Dieta:** havia ações no servidor que nenhuma tela chamava (apagar dieta, criar/editar/apagar fase, apagar evento,
     criar/editar/apagar ajuste, editar foto) e a tela só **criava** check-in, evento e dieta. Fechado na parte 4.
4. **Dieta: tudo o que o MCP fazia ganha tela** (pedido "todas", 2026-12-21; `diet-manage.tsx`): editar check-in (relato;
   a mensagem original `report`, que a tela não mostra, é repassada para a correção não a apagar), editar e apagar evento
   (na lista do check-in), editar dados e apagar dieta (ao lado de "Ver refeições"), criar/editar/apagar ajuste (no
   diálogo da dieta), criar/editar/apagar fase (seção "Fases" da Visão geral) e corrigir data, pose, jejum e observação
   de uma foto (lápis no visualizador). Todo apagar pede confirmação e não tem desfazer.

## Fora do escopo

- Enviar fotos e PDFs pelo MCP (arquivos só pela tela, por desenho). Na Dieta, mudou na [spec 146](146-diet-files-through-mcp.md).
- Apagar a tabela `document_extractions` e as variáveis da Vercel.

## Verificação

- `tsc` e ESLint sem avisos; 464 testes de unidade; `mcp-write` e `mcp-write-diet` no schema `teste` (o teste novo da
  foto: muda pose, data, jejum e check-in, recusa foto de outra pessoa e pedido sem campo).
- Parte 4 no navegador (conta local, tela larga): a seção Fases lista as 6 fases; os diálogos de fase, check-in (com os
  dados preenchidos), foto (com o seletor de data aberto), dieta (ajustes, "Novo ajuste") abrem sem erro. Nada foi salvo
  nem apagado nessa verificação; `tsc` e ESLint limpos.
- Navegador (conta local, tela larga e celular): o visualizador abre, a lixeira mostra a confirmação e **Cancelar** a
  fecha; **não apaguei nenhuma foto real**. O formulário "Lançar mês" abre com "Anexar holerite (PDF)" e a aba de
  horas pagas renderiza, sem erro no console.
- **e2e na conta local de testes** (autorizado pelo usuário em 2026-12-21; desktop e celular, 5 de 5 em cada): `diet-manage.spec.ts`
  (fases; e um check-in de 15/01/2020 com foto, evento, dieta e ajuste: criar, corrigir os dados e apagar cada um, inclusive
  a foto avulsa e o check-in, conferindo que o `report`/peso volta preenchido) e `payslip-attach.spec.ts` (o substituto do
  e2e da leitura: anexa o PDF, abre pela rota autenticada, não duplica o mesmo arquivo e recusa o que não é PDF). Cada
  cenário apaga o que cria; conferido no banco, sem resíduo.
- **Achados pelos e2e, corrigidos:** (1) um ajuste novo nascia com a data de hoje e sumia da lista de um check-in antigo
  (a lista é do período): agora nasce no último dia do período; (2) `R2Storage.put` recebia 411 do MinIO local (corpo sem
  `Content-Length` sob o `fetch` do Next): o cabeçalho agora vai explícito; antes, só o desvio `DOCUMENT_STORAGE_DIR` dos
  servidores de teste escondia isso.
- Não verificado: a limpeza das variáveis `GEMINI_*` na Vercel (produção) e o envio de foto de um check-in novo pelo
  celular real (o e2e usa o Chrome emulado).
