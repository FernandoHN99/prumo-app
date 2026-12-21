# Leitura de documentos por IA

Infraestrutura genérica da [spec 101](../../../.ai/specs/101-payslip-pdf-reading.md);
o plano completo está em
[Leitura de documentos com IA](../../../.ai/context/document-ai-plan.md). Cada tipo de
documento mora no módulo da área dele (o holerite, em `src/modules/income`); aqui
fica só o que serve a todos.

- **A IA só transcreve.** Ela devolve dados no schema do tipo de documento; quem
  classifica, calcula, valida e confere contra os totais é código do domínio, e quem
  grava é a ação do usuário depois da revisão dele. Nenhuma chamada à IA grava nos
  dados da área, e o modelo não tem ferramentas.
- **Provedor atrás de `DocumentExtractor`** (`domain/extractor.ts`). O Gemini é o
  adaptador `infrastructure/ai/gemini.ts`; trocar de provedor é um adaptador novo e
  `AI_PROVIDER`. Nenhuma regra de documento importa o Gemini. O plano gratuito pode ser usado
  pelo Google para melhorar produtos: o usuário começou nele (2026-11-04) só com o texto
  sem dados pessoais de holerites; **documento de saúde exige o plano pago**. `GEMINI_MODEL`
  aceita uma lista de modelos (o seguinte tenta se um está sem capacidade ou sem cota), e o schema
  enviado não leva `maxLength`, `minLength` nem `maxItems`, que a API real recusa.
- **Privacidade primeiro:** o texto sai do PDF (`infrastructure/pdf-text.ts`), perde o que
  identifica a pessoa (cada tipo de documento tem a sua redação, e
  `domain/redaction.ts` tem os padrões comuns) e, se ainda sobrar um identificador, a
  leitura é recusada (`UNSAFE_TEXT`) em vez de enviar. A tabela `document_extractions`
  registra só tipo, provedor, modelo e tamanhos, nunca o conteúdo, e dá o limite diário.
- **Armazenamento privado** (`FileStorage`, spec 103): disco no desenvolvimento, R2 em produção, escolhido
  por `getFileStorage()`; o bucket nunca é público e o navegador nunca recebe o endereço dele (uma rota
  autenticada repassa os bytes).
- **Só PDF com camada de texto**, até 2 MB e 5 páginas. Escaneados e fotos ficam para
  depois (OCR).
- **Tipo novo de documento:** o schema (zod, do qual sai o schema JSON do modelo), as
  instruções, a redação e a conferência ficam no módulo da área, com a concessão do
  módulo conferida antes de qualquer leitura. Não crie uma segunda infraestrutura.
- Testes sem rede: `tests/support/pdf.ts` gera um PDF inventado e
  `tests/support/fake-gemini.mjs` é um Gemini de mentira (configurações `gemini-falso` e
  `holerite-ia-teste` do `.claude/launch.json`). Os PDFs reais ficam fora do Git;
  `pnpm documents:check <pasta> [--no-ai]` mede a leitura neles sem gravar nada.
