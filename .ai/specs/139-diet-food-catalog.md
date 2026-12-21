# 139. Dieta: cadastro de alimentos com uma fonte só

Status: no ar desde 2026-12-13, com os macros das 30 dietas importados na produção (registro em `.ai/context/production.md`).

## Pedido

O usuário (2026-12-13) pediu para levar à produção as calorias e os macros de todas as dietas, conferidos, guardando os alimentos no banco com a fonte, na ordem combinada na
[spec 137](137-health-diet.md), e com uma regra: **o mesmo alimento usa sempre a mesma base, em qualquer dieta**; nunca duas origens para o mesmo alimento.

## Decisões

- **`diet_foods`**, do usuário: cada alimento uma vez, com a fonte, o código nela, o nome na fonte, os valores por 100 g e o peso da unidade e do ml. Nome único (sem caixa e
  acento) e registro da fonte único (`source` + `source_code`).
- **`diet_item_foods`**: os gramas de cada alimento num item da dieta ("ovo + 4 claras" são dois). O item continua guardando os números prontos, que as telas leem.
- **Quem calcula é o servidor** (`resolveItemNumbers`): com `foods`, os números enviados são ignorados. Número digitado só com fonte `MANUAL` ou `PROFESSIONAL`; de tabela ou
  rótulo (`TACO`, `TBCA`, `USDA`, `OPEN_FOOD_FACTS`, `LABEL`) é recusado fora do cadastro, na tela, no MCP e na importação.
- **Cadastrar o que já existe é recusado**, e um parecido (mesma primeira palavra, no nome ou no nome da fonte) pede a confirmação `distinct: true`. É um aviso: o sistema não
  sabe sozinho que "macaxeira" e "mandioca" são o mesmo alimento.
- **Corrigir um alimento recalcula** todas as dietas que o usam, mantendo os gramas e a nota de cada item.
- MCP: `salvar_alimento_dieta`, as duas tabelas no catálogo, `composicao` em `detalhe_dieta`; são 52 ferramentas. Sem tela própria para o cadastro nesta entrega.
- Backup da Dieta na versão 2, com as duas tabelas; a versão 1 ainda restaura, sem elas.

## De onde vêm os números

`02-Organizado/_scripts/macros.py` gera `dados/alimentos.json` (34 alimentos) e `dados/macros_itens.json` (230 combinações de texto, quantidade e unidade). O `diet:import` lê os dois;
`--so-macros` grava só o cadastro e as calorias das dietas já importadas, sem tocar em check-ins, fotos, textos e refeições.

| Fonte | Alimentos | Itens |
| --- | --- | --- |
| TACO | 24 | 540 |
| TBCA | geleia, granola, whey, cottage, leite desnatado e pasta de amendoim | 166 |
| USDA | bolacha de arroz e cookie | 17 |
| Open Food Facts | farelo de aveia (Mãe Terra) e requeijão light (Vigor) | 39 |
| Não contam | creatina e verduras à vontade | 142 |

O item composto conta na fonte do primeiro alimento. O motivo de cada fonte que não é a TACO está em `notes` do alimento. Os critérios (primeira opção, pesos, estimativas) são os da spec 137.

## Conferido

- Os 34 registros contra as fontes em 2026-12-13: a TACO por duas cópias independentes da tabela, a TBCA, a USDA e o Open Food Facts consultados de novo. Nenhuma divergência.
- A composição foi refeita do zero, por outro roteiro: 228 de 230 combinações iguais às anteriores. As duas que mudaram são uma correção: em "cottage, requeijão light" vale a primeira
  opção, o cottage (D26 e D27, 19 kcal por dia a menos).
- Em SQL, nos 904 itens: todo item é a soma do cadastro, nenhum sem número, nenhum de tabela sem cadastro. As 30 dietas completas, e 28 com a mesma média de antes.
- Testes: `diet-foods.test.ts`, `mcp-write-diet.test.ts` (recusas, recálculo, dono) e `diet-backup.test.ts` (versão 2 e versão 1).
