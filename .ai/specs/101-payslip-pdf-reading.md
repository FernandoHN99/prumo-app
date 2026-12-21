# 101 — Leitura do holerite em PDF

> **Removida pela [spec 143](143-no-in-app-ai-photo-delete-mcp-parity.md) (2026-12-21):** o app não chama mais IA; o padrão fica registrado lá. Texto histórico abaixo.

Estado: implementada e conferida localmente em 2026-11-03, sem commit nem publicação.
Fatia 3 do plano em [Leitura de documentos com IA e ajustes de Recebimentos](../context/document-ai-plan.md);
falta a chamada real ao Gemini, que precisa da chave do usuário (ver "O que depende do usuário").
**Revisada pela [spec 105](105-receipt-with-paid-hours.md) (2026-11-04):** o botão só existe dentro do
formulário do **Novo recebimento** (em destaque, no topo); o do cabeçalho de Recebimentos e o das Horas
extras saíram, e a leitura preenche também a aba de horas pagas.
Origem: pedido do usuário em 2026-11-03 de anexar o holerite em PDF e ter o lançamento
pronto, com o Gemini no plano pago e teto de gasto (decisão dele).

## Fluxo

PDF → texto (`unpdf`, com as colunas preservadas) → **remoção dos dados pessoais** →
Gemini (JSON no schema) → **conferência no código** → prévia → o usuário revisa o
formulário do mês → Salvar (a ação de sempre). A IA não grava nada.

- **Botão "Ler holerite (PDF)"** no topo do formulário do recebimento (spec 105; antes havia também um no
  cabeçalho). Num recebimento novo, a leitura troca o mês pela competência do PDF e preenche o resto;
  num recebimento aberto, acrescenta ao mês (só se o PDF for da mesma competência; senão avisa) e serve
  para um segundo PDF do mês (as férias, por exemplo).
- **O que preenche:** a competência (a REFERÊNCIA do PDF, nunca a data de pagamento), as
  linhas do holerite (salário, férias, 13º, PLR, cada uma com o bruto somado das linhas
  dela e "tributável" pelo tipo), a empresa (reconhecida entre as já usadas: "ACME" ⊂
  "4783-ACME DO BRASIL…") e o **líquido** somado ao campo "Salário líquido + extras". Um
  painel "Lido do PDF" mostra o que entrou, as horas extras encontradas e os avisos.
- **Sem duplicar:** uma linha que o mês já tem (mesmo tipo e mesmo valor) não entra de novo,
  e o líquido só soma quando alguma linha entra. Ex.: as férias aparecem no PDF das férias e
  de novo no PDF do mês; o segundo PDF acrescenta só o salário. Ler o mesmo PDF duas vezes não
  muda nada.
- **Horas pagas** (adicionais, DSR, valor da hora) saem da leitura, aparecem no painel e são
  registradas em Horas extras pela [spec 102](102-payslip-overtime-hours.md); depois de salvar o
  mês, o app pergunta se quer registrá-las agora.

## Arquitetura (o que ficou onde)

- `src/modules/documents/` (genérico, [AGENTS.md](../../src/modules/documents/AGENTS.md)): a
  interface `DocumentExtractor`, o adaptador `GeminiExtractor` (fetch direto, chave no header,
  `temperature 0`, JSON com `responseJsonSchema` e, se o servidor recusar o schema, uma nova
  tentativa sem ele), a leitura do PDF, a redação de identificadores, a escolha do provedor
  por configuração e o registro das chamadas.
- `src/modules/income/domain/payslip-document.ts`: o schema da transcrição (zod; o schema
  JSON do modelo sai dele), as instruções, a redação do holerite, e tudo o que decide:
  competência, classificação das linhas, adicional das horas extras pelo valor, conferência.
  `payslip-merge.ts` (sem zod, para o navegador) aplica a prévia a um mês.
- `src/modules/income/application/payslip-import.ts` e a rota
  `POST /api/recebimentos/holerite` (JSON com o PDF em base64, mesma origem, concessão `INCOME`,
  `maxDuration` 60 s): orquestram e devolvem a prévia. Só o código do app grava, e depois da
  revisão do usuário.
- Tabela `document_extractions` (migração `20261103211814_document_extractions`): só o registro
  (tipo, provedor, modelo, estado, código do erro, caracteres enviados, avisos, duração), sem o
  conteúdo. Dá o **limite diário por usuário** (`AI_DAILY_LIMIT`, padrão 20 por 24 h). Fica
  fora do backup: é registro operacional, não dado do usuário. O PDF lido é guardado, se
  houver armazenamento, pela [spec 103](103-income-document-attachments.md).

## Conferências (onde a IA não manda)

1. O JSON precisa seguir o schema (senão `BAD_RESPONSE`).
2. **Evidência:** todo valor transcrito (linhas e totais) precisa aparecer inteiro no texto
   extraído; o que não aparece é descartado com aviso (nada de número inventado).
3. **Aritmética:** soma dos proventos = total de vencimentos; soma dos descontos = total de
   descontos; vencimentos − descontos = líquido. Página com duas vias (dezembro a fevereiro)
   é detectada pelo dobro do total, e só uma via conta.
4. A competência, a data de pagamento e as quantidades são lidas por código (mês por extenso,
   `mm/aaaa`, horas `009:00 hs` ou `173.33`).
5. **O adicional vem do valor pago**, comparado com o valor da hora normal: o código 3034
   "OVERTIME 25%" de outubro/26 (69 h, R$ 4.999,30 = R$ 83,28/h = 1,5 × R$ 55,52) é 50%, e o
   aviso diz que o nome erra.
6. Erro de conferência vira aviso vermelho no painel (os números podem estar errados); o
   formulário continua editável. Nada é salvo sem o clique do usuário.

## Privacidade

- Só o **texto** do PDF vai ao provedor, depois de tirar nome, matrícula, cargo, banco, agência,
  conta, CPF, e-mail e telefone. Se ainda sobrar um identificador, a leitura é recusada
  (`UNSAFE_TEXT`). Nos 22 holerites de 2025 e 2026, nenhum identificador sobrou (conferido com
  `pnpm documents:check <pasta> --no-ai --leak <nome,matrícula,…>`, que não chama a IA).
- O Google, no plano gratuito, pode usar o que recebe e deixar revisores lerem. A decisão inicial do
  usuário era o plano **pago**, com teto de gasto; em **2026-11-04 ele pediu para começar no gratuito**,
  por ora. Por isso só o texto sem dados pessoais sai do app, e os valores do holerite (salário,
  descontos, horas) vão ao Google. Passar ao pago é só ativar o faturamento no projeto do Google
  Cloud da chave, sem mexer no código; é obrigatório antes de enviar documentos de saúde.
- O plano gratuito tem cota baixa por minuto e por dia, e modelos às vezes sem capacidade (503): o
  adaptador tenta o modelo seguinte da lista `GEMINI_MODEL` (padrão `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.5-flash`,
  `gemini-3.6-flash`), e o `documents:check` espera 13 s entre os PDFs.
- A chave só existe no servidor (`GEMINI_API_KEY`), vai no header e nunca na URL; os logs não
  trazem o conteúdo; o PDF original só é guardado no armazenamento privado da spec 103.

## O que depende do usuário

1. `GEMINI_API_KEY`: no `.env` local e **cadastrada na Vercel, só em Production** (2026-11-04, pelo MCP da
   Vercel, como `sensitive`); opcionalmente `GEMINI_MODEL` (lista separada por vírgula) e `AI_DAILY_LIMIT`.
2. Rodar `pnpm documents:check "<pasta dos holerites>"` com a chave: lê os 22 PDFs, confere as
   somas e mostra o acerto, sem gravar nada. É a prova de que a leitura serve antes de confiar nela.
3. **Chamada real testada em 2026-11-04** (`generateContent`, chave no header): o `gemini-3.5-flash`
   leu o holerite inventado certo em 14 s. Dois achados: o Google responde 400 ("invalid argument", sem
   citar o schema) se o schema tem `maxLength`, `minLength` ou `maxItems`, então o schema enviado não os
   leva (o zod confere com eles); e os modelos às vezes respondem 503 por alta demanda, daí a lista de modelos.

## Verificação

- `tests/unit/payslip-document.test.ts` (14) e `tests/unit/documents.test.ts` (12): competência,
  valores e quantidades, classificação das linhas (os nomes reais dos holerites), redação nos
  dois leiautes, valor que não está no texto, duas vias, o OVERTIME 25%, férias em dois PDFs sem
  duplicar, 13º e PLR, o adaptador do Gemini (chave no header, schema, nova tentativa, erros por
  código, base da API), o provedor, o limite diário e um PDF de verdade gerado nos testes.
- `tests/integration/payslip-import.test.ts` (schema `recebimentos_teste`, 4): o que sai do app
  não tem dados pessoais, o registro não tem conteúdo, o mês já lançado vem junto, falhas viram
  código, o limite diário por usuário e a concessão.
- `tests/e2e/payslip-pdf.spec.ts` (servidor `holerite-ia-teste` com o `gemini-falso`; Chrome,
  Android e iPhone; também no servidor de produção `next start`): o PDF abre um mês
  novo preenchido com os avisos e sem gravar, o mesmo PDF não duplica, mês aberto recusa outra
  competência, cota e resposta ruim aparecem, PDF sem texto e arquivo que não é PDF.
- Os 22 holerites reais: texto extraído e sem identificadores nos três leiautes.
- **Leitura real pelo Gemini (`pnpm documents:check`, 2026-11-04): 22 dos 22 holerites** voltaram
  certos (21 na primeira rodada, no plano gratuito, e o de outubro/2025 depois do pagamento), com os totais fechando e os números iguais aos do banco: competência, bruto, líquido e horas
  (março/26 9 h a 75%; maio 7 h a 75%; junho 49 h a 50% e 2 h a 100%; julho 12 h a 50%; agosto 8 h a 50% e
  15 h a 100%; setembro 18 h a 75% e 13 h a 100%, com salário R$ 11.705,12 + férias R$ 1.730,77; outubro 14 h a
  75% e 69 h a 50%, com o aviso de que o "OVERTIME 25%" paga 50%; o PDF só das férias, os dois 13º de 2025 e
  2026 e os três leiautes). Falhas da primeira rodada: 503 "alta demanda" e 429
  de cota do plano gratuito (os modelos "flash" esgotam rápido; os "lite" responderam a quase tudo) e um falso
  erro por uma linha "Dep 00" (dependentes), corrigido nas instruções e na conferência (valor ilegível numa
  linha informativa é ignorado; noutras linhas só é erro se os totais não fecham). Nenhuma dessas falhas foi
  de leitura errada: a conferência dos totais e dos valores no texto não deixou nada passar.
- **Cobrança da chave (2026-11-04):** depois de ~70 chamadas de teste, a API passou a responder **402
  "seus créditos pré-pagos acabaram"** (o projeto do AI Studio cobra por crédito pré-pago). O usuário fez o
  pagamento no Google Cloud e a chave voltou a responder (HTTP 200) no mesmo dia. O app trata o 402 como erro do
  provedor (`PROVIDER_ERROR`, sem tentar outros modelos), com a mensagem do Google no registro do servidor.
- `pnpm check`, o build de produção (rota `/api/recebimentos/holerite`) e as suítes passam.
