# Leitura de documentos com IA e ajustes de Recebimentos

> **Histórico.** A leitura por IA dentro do app foi removida pela [spec 143](../specs/143-no-in-app-ai-photo-delete-mcp-parity.md) (2026-12-21); o padrão desacoplado está lá como referência. O resto (outras entradas, saídas negativas, anexos) segue valendo.

Registrado em: 2026-11-03. Origem: pedido do usuário na conversa de 2026-11-03,
com um estudo anterior de outra IA (o fluxo PDF → texto → IA → JSON validado →
revisão → banco) e a pasta `<pasta pessoal na nuvem>` (holerites em PDF
de 2025 e 2026 e as folhas de horas). Este documento é a fonte principal do
plano; cada fatia ganha a própria spec quando for definida. Ele substitui o item
"Anexos e leitura automática" do [backlog](backlog.md), que fica só com a
referência.

Separação: **fatos observados**, **decisões do usuário**, **propostas** (ainda
sem spec) e **pontos abertos**.

## Pedido

1. Anexar o holerite em PDF ao lançar um recebimento e ter o lançamento pronto:
   competência, holerite, líquido, e as horas extras pagas nas Horas extras.
   As horas declaradas continuam vindo da folha `.xlsx` (spec 098).
2. Poder lançar renda que não vem da empresa (exemplo: FGTS do aniversário).
3. Poder lançar saída negativa (estorno, ou o reembolso que chega no mês seguinte).
4. A infraestrutura de documentos serve a outras áreas no futuro (saúde,
   fitness), sem virar uma plataforma genérica antes da hora.

## Fatos observados

- O projeto não tinha SDK de IA, leitor de PDF nem cliente de storage. Os
  precedentes reaproveitáveis são os provedores de cotação
  (`src/modules/quotes/infrastructure/`) e a rota de importação das folhas, com
  prévia (`check`) e gravação (`apply`).
- Os 22 holerites (2025-05 a 2026-10) têm camada de texto e 2 a 3 KB cada; a
  extração de texto com posições (`unpdf`) funcionou em todos. Não precisa de OCR.
- Há três layouts: 2025-05 a 2025-11; 2025-12 a 2026-05 (a página traz duas
  cópias do holerite); e 2026-06 em diante, do sistema novo de folha. Um parser
  fixo quebraria na próxima troca.
- Armadilhas: a competência é a REFERÊNCIA, não a data de pagamento; o código
  3034 "OVERTIME 25%" de outubro/26 (69 h, R$ 4.999,30) paga R$ 83,28/h, que é
  1,5 × R$ 55,52 (11.104 ÷ 200), ou seja, 50%; as férias de setembro aparecem
  num PDF próprio e de novo no de setembro, com o desconto "9953 Líquido Férias";
  o texto cru não separa vencimentos de descontos sem a posição ou o código.
- Um holerite não diz de qual mês de trabalho são as horas. No Dev (2026-11-03),
  o holerite de outubro (14 h a 75% e 69 h a 50%) está todo atribuído a setembro,
  que declarou 14 h.
- Saídas negativas eram recusadas em três lugares: `parseAmountInput`, o
  `optionalAmount` da ação e o CHECK `income_months_values_not_negative`.
- O FGTS de novembro/26 está no Dev como holerite do tipo Outro, não tributável,
  e dentro do líquido do mês. Pelo código, uma linha assim entra na coluna Bruto
  da tabela; o cálculo das horas extras só lê holerites do tipo Salário
  (`overtime-data.ts`) e não é afetado. Não há onde lançar renda de outra fonte.
- Os termos do Google (https://aistudio.google.com/docs/terms): no tier
  gratuito, o conteúdo enviado e as respostas podem melhorar os produtos do
  Google e ser lidos por revisores, e o texto pede que não se envie dado pessoal
  ou sensível; no pago, o conteúdo não é usado para isso. Os limites do tier
  gratuito variam por modelo e não foram confirmados na página oficial.

## Decisões do usuário (2026-11-03)

- **Gemini no plano pago, com teto de gasto**, e redação de dados pessoais antes
  do envio. **Revisto em 2026-11-04:** o usuário pediu para **começar no plano gratuito**, por ora
  (a chave foi criada no AI Studio e está só no `.env` local). No gratuito, o Google pode usar o
  conteúdo enviado e deixar revisores lerem; por isso só o texto sem dados pessoais sai do app (nome,
  CPF, matrícula e conta nunca vão), mas os valores do holerite vão. Migrar para o pago (faturamento no
  projeto do Google Cloud, sem mexer no código) fica para quando ele quiser; é obrigatório antes de
  enviar qualquer documento de saúde.
- **R2 (Cloudflare) para o original do PDF, só na fatia 5.**
- **Migrar o FGTS de novembro/26 para "Outras entradas"** quando ela existir.
- **Saída negativa só em Cartão, PIX e VA/VR gasto.** Salário líquido + extras e
  VA/VR recebido continuam sem negativo.

## Proposta de arquitetura (leitura de documentos)

Fluxo: upload → `documents` (hash, dono, estado) → texto (`unpdf`) → redação →
`DocumentExtractor` (adaptador Gemini) → JSON → validação → extração "para
revisar" → o usuário revisa o formulário já preenchido → confirma → serviços de
Recebimentos que já existem. A IA só devolve dados; quem grava é a ação de
confirmar, com sessão, concessão e escopo do usuário.

- `src/modules/documents/`: `infrastructure/pdf-text.ts`, `infrastructure/ai/`
  (interface `DocumentExtractor` e `gemini.ts`, com `fetch` direto, `temperature 0`,
  saída JSON com schema, chave no header), `infrastructure/storage/` (interface
  `FileStorage`, adaptadores de disco e R2) e um registro de tipos de documento
  (`kind`, módulo exigido, schema, instruções, redação, validação, conversão).
- `src/modules/income/` registra o tipo `PAYSLIP`: schema zod, validadores e a
  conversão para `income_months`, `income_payslips`, `income_hour_records` e
  `overtime_payments`.
- Provedor e modelo em variáveis de ambiente; trocar de provedor é um adaptador.
- Validação em camadas: schema; evidência (todo valor devolvido aparece no texto
  extraído); aritmética (Σ vencimentos, Σ descontos e líquido batem com os
  totais); regras do negócio (duplicado por hash ou por competência, tipo e
  bruto; férias duplicadas; adicional derivado do valor; DSR do PDF contra o
  calculado); e os CHECKs do banco.
- Horas extras: o app sugere a distribuição das horas do holerite pelos meses de
  trabalho (primeiro o mês anterior, depois os mais antigos em aberto) e o que
  sobrar fica "sem mês" para o usuário decidir. Cada pedaço vira um
  `overtime_payments`.
- Segurança: bucket privado sem acesso público, chave `users/{userId}/{docId}`,
  download por rota autenticada com URL assinada de até 60 s, só PDF (`%PDF-`),
  até 2 MB, o texto do PDF tratado como dado, sem ferramentas para o modelo,
  limite diário por usuário, chave só no servidor, logs sem conteúdo, testes com
  provedor falso e holerites anonimizados, PDFs reais fora do Git. O Preview da
  Vercel usa o banco da produção: as variáveis do bucket e da chave ficam só em
  Production.

## Fatias

| # | Fatia | Estado |
|---|---|---|
| 1 | Saídas negativas em Cartão, PIX e VA/VR gasto ([spec 099](../specs/099-negative-expense-values.md)) | implementada e commitada na `dev` (2026-11-03) |
| 2 | Outras entradas (`income_entries`: FGTS, estornos, vendas), backup v5, migrar o FGTS de novembro ([spec 100](../specs/100-income-other-entries.md)) | implementada no Dev (2026-11-03) |
| 3 | Leitura do holerite: texto, redação, Gemini, validação e revisão; script `documents:check` que roda a pasta dos 22 PDFs ([spec 101](../specs/101-payslip-pdf-reading.md)) | implementada no Dev (2026-11-03); chamada real ao Gemini testada em 2026-11-04 (22 de 22 holerites lidos certos) |
| 4 | Pagamento das horas extras pelo holerite, com a distribuição por mês de trabalho ([spec 102](../specs/102-payslip-overtime-hours.md)) | implementada no Dev (2026-11-03) |
| 5 | Anexo privado no R2, com visualizar e baixar ([spec 103](../specs/103-income-document-attachments.md)) | implementada no Dev (2026-11-03); R2 real testado em 2026-11-04; variáveis cadastradas na Vercel (Production) |

## Desvios do plano original (decididos durante a implementação)

- **2026-11-04, pedido do usuário ([spec 105](../specs/105-receipt-with-paid-hours.md)):** o botão de ler o
  holerite só existe dentro do "Novo recebimento", e a distribuição das horas pagas (fatia 4) virou uma aba
  desse formulário, gravada junto do dinheiro; "Horas extras" é só para declarar. Isso substitui o botão do
  cabeçalho, o repasse entre telas e o diálogo "Horas do holerite" descritos nas fatias 3 e 4.
- Não há tabela `documents` na fatia 3: a leitura não guarda nada. O PDF é guardado na fatia 5, na tabela
  `income_documents` (a do módulo de Recebimentos, com o mês); o registro genérico das chamadas à IA é
  `document_extractions`, sem o conteúdo.
- A leitura devolve só uma prévia; o formulário do mês é a revisão e o salvar de sempre é a confirmação.
- O PDF não é redigido no armazenamento: o original fica inteiro no bucket privado; só o texto enviado ao
  provedor perde os dados pessoais.
- Comparar o DSR do PDF com o calculado pelo app (previsto no plano) não foi feito.

## Pontos abertos

- Escolha do modelo do Gemini (o padrão `gemini-3.6-flash` veio da página de modelos do Google e não foi
  testado com chave) e do teto de gasto: o usuário define ao criar a chave.
- Como tratar documentos de saúde: não enviar a provedor nenhum antes de definir
  a política deles.
- Carregar os 22 PDFs antigos (2025 e 2026) em simulação para medir o acerto
  antes de gravar qualquer coisa.
