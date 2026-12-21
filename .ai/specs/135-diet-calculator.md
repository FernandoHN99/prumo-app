# 135 — Calculadora de dieta

Estado: **no ar desde 2026-12-13** (feita e conferida na `dev` em 2026-12-10). Verificado: 13 unitários do
domínio e os de áreas; `pnpm check` limpo nos arquivos da tarefa (o `tsc` só acusa tipos antigos gerados em pastas `.next*`,
alheios a esta spec); E2E `diet-calculator` e `area-toggle` no schema de teste, em Chrome, Android e iPhone (28 de 28 com `--workers=2`; com 4 workers o `next dev` estoura o tempo de login e de abertura em rodadas alternadas, sem relação com a mudança); tela larga
(1024 px) e celular (375 px) no navegador interno. Revisão independente por subagente somente leitura (o Codex CLI não está
instalado nesta máquina): sem bloqueantes; os achados corrigidos estão em "Revisão". Falta o usuário testar com os números
dele.
Origem: pedido do usuário em 2026-12-10 (`/new-task`): trazer para o app, como ferramenta igual à CLT × PJ, a tela de
cálculo de dieta do TCC dele (NutrIA, `Configurações → Configuração de Perfil`, repositório local
`<pasta pessoal>`), que calcula a meta diária de calorias e a divide em proteína, gordura e
carboidrato conforme o objetivo. Outro chat trabalha em paralelo numa área "Dieta" dentro de Saúde (dietas, fotos de
evolução); esta spec é só a calculadora, sem dados no servidor.

Respostas da rodada de perguntas (2026-12-10): fórmula **Mifflin–St Jeor** (a que o NutrIA implementa, embora o
comentário diga Harris–Benedict); ferramenta no grupo **Ferramentas**, com interruptor próprio; ao digitar uma meta
calórica nova, **os três macros são limpos**, como no NutrIA; os coeficientes ficam **ajustáveis no botão "Ajustes"**,
com os valores do NutrIA como padrão. Na aprovação, o usuário trocou o nome para **"Calculadora de dieta"** (mais
geral), pediu uma rota que não brigue com a futura aba "Dieta" de Saúde e liberou **melhorias pequenas** sobre o NutrIA
(seção própria abaixo).

## Fatos observados (código do NutrIA, 2026-12-10)

- `frontend/src/utils/utils.ts`: `calcularTMB` = `10 × peso + 6,25 × altura − 5 × idade`, `+5` para homem e `−161`
  para mulher (Mifflin–St Jeor); `calcularTMT` = TMB × fator; `calcularTMF`: perda = TMT × 0,8, ganho = TMT + 300,
  manutenção = TMT.
- `frontend/src/config/variaveis.ts`: fatores de atividade sedentário 1,2, leve 1,375, moderado 1,55, intenso 1,725,
  muito intenso 1,9; descrições: sedentário "exercício mínimo", leve "1-3 dias por semana", moderado "3-5", intenso
  "6-7", muito intenso "atleta, 2x por dia".
- `DadosPerfilScreen.tsx` (`calcularMetas`): proteína 2,1 g/kg no ganho e 2,5 g/kg na perda e manutenção; gordura
  0,6 g/kg para homem e 0,9 g/kg para mulher; carboidrato = `(meta − 4 × proteína − 9 × gordura) / 4`. TMB, TMT, meta,
  proteína, gordura e carboidrato arredondados a inteiros em sequência; macro negativo dá erro (alerta). Limite de cada
  macro = `(meta − kcal dos outros dois) / fator`, arredondado. Salvar exige `|meta − soma| < 4 kcal`. Uma meta
  digitada que difira da sugestão limpa os três macros. O peso ideal é guardado e não entra em conta nenhuma.

## Decisões

- **Lugar e nome.** Área **"Calculadora de dieta"** no grupo **Ferramentas**, depois de CLT × PJ: `key:
  "diet-calculator"`, rota **`/calculadora-dieta`** (a futura aba de Saúde fica livre para `/dieta`), ícone Phosphor
  de garfo e faca. Concessão própria **`DIET_CALCULATOR`** (valor novo no enum `AppModule`, migração só com `ALTER TYPE
  ... ADD VALUE`), interruptor na seção "Áreas" da Configuração. Conta nova nasce com ela ligada (como CLT × PJ);
  contas existentes ligam na Configuração, sem carga de linhas. Código em `src/modules/diet-calculator/`.
- **Sem banco, sem MCP, sem backup.** Os campos ficam num rascunho no navegador (`localStorage`, com `try/catch`, e a
  tela funciona sem ele), como a CLT × PJ, mas **com uma chave por conta** (`diet-calculator-draft:<id>`), porque peso e
  idade são dados de saúde e um navegador compartilhado não deve mostrá-los à conta seguinte. Não há "Salvar": o que no NutrIA habilitava o botão vira o **indicador da
  distribuição**.
- **O que se preenche (Perfil):** sexo (masculino/feminino, porque a fórmula pede), idade em anos, peso atual em kg
  (uma casa decimal, vírgula ou ponto), altura em cm, nível de atividade (cinco, com a descrição do NutrIA) e objetivo
  (perda, manutenção, ganho). O peso ideal do NutrIA fica de fora. Faixas aceitas: idade 15–100, peso 30–300 kg,
  altura 100–250 cm (decisão técnica, reversível).
- **"Calcular metas"** substitui os resultados seguindo o NutrIA, com os coeficientes dos Ajustes:
  1. TMB = Mifflin–St Jeor, arredondada.
  2. Gasto diário = TMB × fator de atividade, arredondado (o "TMT" do NutrIA, aqui visível).
  3. Meta diária = gasto × (1 − déficit) na perda, gasto + superávit no ganho, o gasto na manutenção; arredondada.
  4. Proteína = peso × g/kg do objetivo; gordura = peso × g/kg do sexo; os dois arredondados a gramas inteiros.
  5. Carboidrato = `(meta − 4 × proteína − 9 × gordura) / 4`, arredondado.
  Mudar só o perfil **não** muda as metas, como no NutrIA; a tela avisa "O perfil mudou. Calcule de novo." até o toque.
- **Editar a meta diária:** campo editável; digitar um valor diferente **limpa os três macros** (decisão do usuário).
  TMB e gasto diário são só leitura (no NutrIA a TMB era editável mas não alimentava nada).
- **Editar os macros:** gramas inteiros, mínimo 0; cada campo mostra "até N g" (o limite com os outros dois fixos) e
  não aceita mais que isso. A cada digitação atualizam g/kg (uma casa), kcal e % da meta de cada macro.
- **Indicador da distribuição:** "**1.920 de 2.000 kcal · faltam 80 kcal**"; com `|soma − meta| < 4`, "**meta
  atingida**" com selo de sucesso (4 kcal é o passo de 1 g de proteína ou carboidrato, a menor mudança possível);
  acima, "passou N kcal". Soma = `4 × P + 9 × G + 4 × C`.
- **Ajustes** (botão padrão `AdjustmentsButton`, modal): proteína em g/kg para perda, manutenção e ganho (2,5, 2,5 e
  2,1); gordura em g/kg para homem e mulher (0,6 e 0,9); déficit da perda em % (20) e superávit do ganho em kcal (300).
  Botão "Voltar ao padrão". Os ajustes vão no mesmo rascunho.
- **Layout:** como a CLT × PJ, perfil à esquerda e resultado à direita; no celular, em coluna. Sem texto de ensino além
  de uma linha de ajuda por campo.

### Melhorias pequenas sobre o NutrIA (liberadas pelo usuário na aprovação)

1. **"Completar com …"**: quando faltam calorias, um botão no indicador fecha a meta numa só ação; no NutrIA a pessoa
   tinha de deduzir o número pelo limite do campo. Ajuste do usuário em 2026-12-10, depois de testar: o botão segue o
   **único campo vazio** ("Completar com proteína (178 g)"), porque é o macro que a pessoa ainda está distribuindo; com
   os três preenchidos, completa o carboidrato (`+N g`); com dois ou três vazios, não aparece. Arredonda **ao mais
   próximo**, como "Calcular metas", limitado ao "até N g": completar o carboidrato vazio dá o mesmo número da sugestão
   (antes arredondava para baixo e dava 248 g contra 249 g da sugestão e do limite, no perfil de 27 anos, 71,6 kg,
   177 cm, moderado, perder peso).
2. **Limite "até N g" arredondado para baixo, com a folga da tolerância** (o NutrIA arredondava ao mais próximo):
   `floor((meta + 3 − kcal dos outros) / fator)`. Preencher o máximo nunca leva a "passou", e a sugestão que soma 1 ou
   2 kcal acima por arredondamento cabe no próprio limite (sem isso, 200 g de proteína apareciam com "até 199 g").
3. **Erro na própria tela, com números**, em vez do alerta genérico: "Proteína e gordura somam 2.150 kcal, acima da meta
   de 1.900 kcal." O formulário não é trocado.
4. **Contexto da meta**: no cartão da meta, a diferença para o gasto ("−20% · −500 kcal por dia") e a variação de peso
   estimada por semana (`diferença × 7 / 7.700 kcal por kg`, rotulada "≈", estimativa).
5. **Aviso quando a meta fica abaixo da TMB** (selo de atenção), porque comer menos que o metabolismo basal é agressivo.
6. **Botão "Calcular metas" sabe quando o perfil mudou** (aviso acima) e fica desabilitado com o perfil incompleto,
   apontando o campo inválido.

- **Domínio puro e testável** em `src/modules/diet-calculator/domain/` (sem React), com coeficientes e fatores num
  `parameters.ts`.

## Fora do escopo

- Guardar perfis ou metas no banco, histórico de peso, a área "Dieta" de Saúde e qualquer ligação com ela (é do outro
  chat); MCP e backup.
- Harris–Benedict ou outras fórmulas, % de gordura corporal (Katch–McArdle), unidades imperiais, fibras e micronutrientes.

## Plano

**Fase 1 — Domínio e testes (TDD).** `tests/unit/diet-calculator.test.ts` antes do código: TMB nos dois sexos; fatores;
meta nos três objetivos; proteína e gordura pelos coeficientes; carboidrato que fecha a meta; erro com macro negativo;
limites "até N g" (para baixo); indicador com diferença de 3 kcal (atingida) e de 4 (falta); "completar com
carboidrato"; o exemplo da conversa (2.000 kcal, 150/60/215 → 195 g de carboidrato dá 1.920 e o limite de proteína vira
170).

**Fase 2 — Concessão e navegação.** Enum `DIET_CALCULATOR` + migração; `areas.ts`, ícone em `area-nav.tsx`,
`area-toggles.ts` (interruptor e `DEFAULT_MODULES`); testes de `areas.test.ts` e dos interruptores.

**Fase 3 — Tela.** `src/app/calculadora-dieta/{layout,page,loading}.tsx` com `requireModulePage("DIET_CALCULATOR")`;
`src/modules/diet-calculator/ui/` (perfil, resultado, indicador, modal de ajustes), reaproveitando `KpiCard`, `Badge`,
`AdjustmentsButton`, `Segmented`, os campos da CLT × PJ e `tailwind-variants`; rascunho no `localStorage`.

**Fase 4 — Verificação e registro.** `pnpm check`, unitários e E2E `tests/e2e/diet-calculator.spec.ts`; conferência
no navegador interno, largo e celular; revisor independente (Codex); guia de estilos, `current-state.md`, índice e esta
spec.

## Revisão

- Volta 1 (navegador, 1024 px): linhas dos macros e campos do perfil apertados com a barra lateral aberta e "Ganhar peso"
  estourando o botão → container queries no painel e rótulos "Perder | Manter | Ganhar".
- Volta 2 (navegador): a sugestão somava 1 kcal acima e o limite mostrava "até 199 g" com 200 g no campo → limite com a
  folga da tolerância (melhoria 2).
- Volta 3 (celular): três colunas cortavam "180" na altura → empilhadas abaixo de 384 px de painel; depois de calcular, a
  tela rola até as metas.
- Revisor independente: mapa de áreas em `docs/architecture.md`, `pnpm auth:access` e o tipo de `grantArea` sem a área;
  comentários do padrão de conta nova; 404 da área desligada sem teste E2E; "Voltar ao padrão" não limpava o erro; aviso
  "perfil mudou" também para ajustes; g/kg dependia do perfil inteiro; rascunho acima da meta travava a redução de um
  macro; rascunho sem separação por conta; `aria-live` no indicador e `aria-describedby` no limite; valores dos cards
  quebrando a 320 px; peso com mais de uma casa; frase do guia de estilos. Todos corrigidos. Fica como estava: a mensagem
  "Calculadora de dieta desligado." (o texto masculino vem de `src/app/actions/areas.ts` para todas as áreas).

## Verificação

- [x] Unitários do domínio, incluindo o exemplo de 2.000 kcal.
- [x] Área aparece só com o interruptor ligado; desligada, `/calculadora-dieta` dá 404 (E2E `area-toggle`).
- [x] Tela larga e celular conferidas no navegador interno.
- [x] `pnpm check` e E2E da tela.
