# 114 — Calculadora CLT × PJ

Estado: **fases 1 (domínio) e 2 (tela e navegação) feitas e conferidas em 2026-11-17, na `dev`, sem commit nem
publicação; a fase 3 (comparações salvas) foi cancelada pelo usuário em 2026-11-17**: o rascunho no navegador basta, sem banco. Layout e escopo aprovados
pelo usuário. Falta o usuário testar a tela com os números reais dele e dizer se "Só o que recebo" e "Todos os direitos" batem
com o que ele espera.
Origem: pedido do usuário em 2026-11-16 (`/new-task`): uma aba nova à esquerda, "calculadora e comparação entre salário
CLT e PJ", em que ele preenche **um** dos lados (uma proposta CLT ou uma proposta PJ) e vê a proposta equivalente do
outro, com tudo o que a CLT dá (VA/VR, plano de saúde, FGTS, 13º, férias com 1/3) e com o que um PJ às vezes também
oferece (plano, VA/VR, férias). Ele quer ver o equivalente **antes de 1 ano, em 1 ano e em 5 anos**, porque a CLT só se
paga de verdade depois que as férias, o 13º e o FGTS (com saque-aniversário) se efetivam; e quer pouca informação por
tela, talvez uma aba por assunto, com um layout simples inspirado em referências da internet.

Respostas da rodada de perguntas (2026-11-16): nome **"CLT × PJ"** no grupo novo **"Ferramentas"**; guardar no banco
**só se o usuário quiser**, dando um nome à comparação e podendo reabri-la; regimes do PJ: **Simples Nacional + alíquota
livre**; layout: **o esboço de abas à esquerda e resultado à direita**.

## Fatos observados (pesquisa de 2026-11-16)

- **Referências de layout** (Contabilizei, Agilize, Contabilidade.com, Meu Tudo, TradeMap, ValorFinal e uma calculadora
  de contratados da Nova Zelândia): todas são mensais ou anuais, nenhuma compara 1 ano com 5 anos; as melhores trazem a
  frase "para igualar, peça R$ X como PJ" (Meu Tudo, TradeMap), os benefícios dos dois lados espelhados (Meu Tudo),
  provisões como interruptor (ValorFinal) e a tabela item a item com a diferença (NZ). As piores pedem cadastro antes do
  resultado e listam 13º, férias e FGTS como se fossem benefícios. O eixo dos prazos é desenho nosso.
- **Parâmetros de 2026** (fontes oficiais; as ressalvas estão em "A verificar"): INSS do empregado em faixas até o teto
  de R$ 7.373,73 (máximo R$ 859,64); IRRF com a tabela de 2026, desconto simplificado de R$ 528,26 e o redutor da Lei
  15.270/2025 (isento até R$ 4.350 de rendimento bruto, redutor decrescente até R$ 6.395); salário mínimo R$ 1.410,27;
  FGTS de 8% e multa de 40% na dispensa; saque-aniversário com alíquota e parcela adicional por faixa de saldo; Simples
  Nacional, Anexos III e V, Fator R de 28%; INSS de 11% sobre o pró-labore (máximo R$ 811,11); retenção de 10% sobre
  dividendos acima de R$ 50 mil por mês para a mesma pessoa; imposto mínimo anual (IRPFM) só acima de R$ 522 mil por ano.

## Decisões

- **Lugar na navegação.** Grupo novo **Ferramentas** na barra lateral (`groupsOf` já agrupa por `area.group`), com a
  área **CLT × PJ** (`key: "clt-pj"`, tela `clt-pj`, rota `/clt-pj`). É área-base como Investimentos: **sem concessão**
  e sem migração só para existir. Ícone de balança/comparação (Phosphor). Trilha e título: texto pequeno "Ferramentas".
- **O que o usuário preenche.** Um seletor **"Partir de: Proposta CLT | Proposta PJ"**. O lado escolhido tem o valor
  principal (CLT: salário bruto, ou o líquido, que o app converte em bruto; PJ: valor da nota por mês); o outro lado é
  **calculado** e mostrado como "Para empatar, peça no PJ R$ X por mês na nota" ou "A CLT equivalente é R$ X bruto
  (R$ Y líquido)".
- **Abas por assunto, à esquerda, e o resultado fixo à direita** (esboço aprovado; as abas e o "Partir de" foram trocados na terceira rodada, abaixo):
  - **Proposta:** o valor principal e os dependentes (IR).
  - **Benefícios:** uma tabela **espelhada CLT | PJ**, por mês: VA/VR, plano de saúde, outros; mais bônus anual
    líquido. O que vem da lei fica travado e rotulado ("por lei"): na CLT, 13º, férias de 30 dias + 1/3 e FGTS de 8%.
    No PJ o usuário preenche o que o contratante oferece: **notas extras por ano** (um "13º" pago, 0 a 1), **dias de
    férias pagos** e os benefícios acima.
  - **Ajustes:** regime do PJ (**Simples Nacional** com Fator R, ou **alíquota que o usuário informar**, que serve para
    MEI e Lucro Presumido), pró-labore (automático em 28% da nota, ou valor informado), contador e custos fixos por mês,
    **dias de férias que ele tira por ano** (padrão 30), rendimento anual do FGTS (estimativa, padrão 5%) e o **prazo
    curto** em meses (de 1 a 11, padrão 6). O padrão de contador e custos fixos é R$ 348 por mês (editável). O reajuste
    anual de cada lado fica na aba Benefícios, em fileira própria (padrão 0%).
  - **Resultado (sempre à vista):** o equivalente em **três prazos** (o prazo curto em meses, como "6 meses", "1 ano" e "5 anos") como três cartões
    clicáveis, sob o título "Escolha o prazo" e cada um com uma bolinha de escolha (cheia no prazo aberto), para ficar claro que são botões; o escolhido abre a **tabela item a item**, com o título "Item a item, somado em 12 meses" (o período do cartão escolhido) e o total "Total em 12 meses": salário líquido dos meses trabalhados, 13º, **férias pagas (o salário do descanso)**, **1/3 de férias**, VA/VR, plano, outros, bônus e FGTS; no PJ, a nota líquida de impostos e contador. Abaixo do valor principal vem o **líquido por mês**, em destaque, **em azul (`chart-up`) e com o sinal ≈** (pedido do usuário; é uma estimativa). O rodapé "Tabelas de 2026" foi removido a pedido dele. Um seletor **"O que contar"**, rotulado **"Só o que recebo"** (modo `pocket`, que a conversa chamava de "No bolso": o que já entrou na conta)
    ou **"Todos os direitos"** (modo `rights`, padrão; chamado "Com FGTS e direitos" até 2026-11-17), cada um com o seu ícone **(i)** dentro do botão, que abre a explicação dessa opção ao passar o mouse ou ao toque (pedido do usuário: o parágrafo fixo "não ficou bom", e um (i) só não bastava). Os rótulos mudaram em 2026-11-17, depois de o usuário dizer que "No bolso" e "Com direitos" não eram claros. **Todos** os assuntos da aba Benefícios (VA/VR, plano, outros, bônus, reajuste e "Só na CLT e só no PJ") são blocos com título em menta, ícone e fundo discreto, por pedido dele.
  - **Celular:** o formulário em coluna e o resultado numa faixa fixa embaixo, com o equivalente do prazo escolhido, que
    abre numa folha (`BottomSheet`) com os três prazos e a tabela. Sem rolagem horizontal da página.
- **Regras de cálculo (domínio puro, sem banco, em reais com arredondamento a centavos em INSS e IRRF).**
  - *CLT, por mês:* INSS progressivo (soma por faixa até o teto); IRRF = imposto da tabela sobre
    `bruto − max(INSS + dependentes, 607,20)`, menos o redutor da Lei 15.270, nunca abaixo de zero; líquido =
    bruto − INSS − IRRF − desconto do plano no holerite (campo opcional). Do líquido ao bruto: bisseção.
  - *13º:* líquido calculado com as mesmas regras do mês (INSS e IRRF próprios sobre o valor do 13º; o redutor vale
    também ali: ver "A verificar"). *Férias:* o 1/3 líquido é o **líquido marginal**:
    `líquido(bruto × 4/3) − líquido(bruto)`, porque a remuneração do mês de férias já é um dos 12 salários.
  - *FGTS:* depósito mensal de 8% sobre `bruto × (1 + 1/12 + 1/36)` (salário, 13º e 1/3 de férias), com correção mensal
    pelo rendimento anual informado. **No bolso:** só os **saques-aniversário** (no mês 12, 24, 36…; saldo × alíquota +
    parcela adicional da faixa, e o saldo cai do valor sacado). **Com direitos:** o **saldo inteiro** com correção.
  - *PJ, por ano estável:* receita anual = nota × (12 − meses sem remuneração + notas extras), com meses sem
    remuneração = `max(0, dias que tira − dias pagos) / 30`. **Simples:** alíquota efetiva =
    `(RBT12 × alíquota da faixa − parcela a deduzir) / RBT12`, com RBT12 = receita anual; **Fator R** =
    `pró-labore anual / receita anual`; com 28% ou mais vale o **Anexo III**, abaixo, o **Anexo V**. DAS = receita ×
    alíquota efetiva. **Pró-labore** automático = 28% da receita mensal média, nunca abaixo do salário mínimo; INSS de
    11% com teto e IRRF pela tabela da CLT (INSS como dedução, ou o simplificado, o que for maior). Líquido do PJ =
    receita − DAS − 12 × (INSS + IRRF do pró-labore) − 12 × custos fixos − retenção de 10% sobre dividendos, quando a
    distribuição passar de R$ 50 mil por mês. **Premissa:** o PJ tem escrituração contábil completa e distribui o lucro
    todo sem imposto (a regra geral da isenção de dividendos), exceto a retenção acima. Com **alíquota livre**, o DAS
    vira `receita × alíquota informada` e o resto segue igual.
  - *Valor de um lado em H meses, por ano de contrato:* o ano é completo (12 meses) ou parcial. **Com direitos:** soma
    proporcional aos meses do ano (13º, 1/3, bônus, FGTS por saldo; no PJ, os meses sem remuneração entram
    proporcionalmente). **No bolso:** 1/3, o mês de descanso pago e o bônus só contam nos anos **completos** (o 13º, não: ver a sétima rodada), o FGTS só pelos saques-aniversário
    e, no PJ, o mês sem remuneração só pesa nos anos completos (antes do primeiro ano o usuário ainda não tirou as
    férias). Benefícios em espécie (VA/VR, plano, outros) valem o valor informado por mês, nos dois lados, como
    **benefício recebido**: o lado que tem o plano mostra o valor dele, o que não tem mostra "—" (não se desconta de novo).
  - *Equivalência:* o valor da proposta preenchida, no prazo e no modo escolhidos, é igualado ao do outro lado por
    **bisseção** sobre a nota (ou sobre o bruto). O valor é crescente no que se busca, então há uma solução única; se a
    busca estourar o limite (R$ 10 milhões por mês), o app diz que não há equivalente em vez de mostrar um número.
  - *Salário e férias na tabela (2026-11-17):* os 12 salários da CLT incluem o mês de descanso, que ela paga; o app o separa em "Férias pagas" (`vacation`) e deixa só os meses trabalhados em "Salário", junto do 1/3 (`vacationThird`), em vez de esconder o descanso dentro do salário. O total não muda. No PJ a linha de férias só tem os dias que o contratante paga, então o descanso aparece em branco, que é o ponto da comparação. Dias de descanso = "dias de férias que você tira" (padrão 30).
  - *Reajuste anual* entra por ano de contrato (`bruto × (1 + r)^ano`), nos dois lados.
- **Parâmetros em um arquivo só**, com ano de referência e fonte em comentário (`parameters.ts`): quando a Receita ou
  o INSS mudarem as tabelas, troca-se um arquivo. (O ano das tabelas fica só em `parameters.ts`; o rodapé da tela foi removido.)
- **Sem texto de ensino na tela.** Rótulos curtos e uma linha de ajuda por campo, no máximo. Explicações longas ficam
  nesta spec e na conversa (regra do projeto sobre a interface).
- **Comparações salvas (fase 3): CANCELADA em 2026-11-17**, por decisão do usuário ("não vamos criar nada no banco por ora"; guardar no navegador já basta). O texto abaixo fica só como registro do que foi pensado e **não deve ser implementado sem novo pedido**. Só quando o usuário pede ("Salvar comparação", com nome); reabrir carrega todos os
  campos. Tabela por usuário com o nome e os campos como JSON versionado; o cálculo nunca é gravado, só as entradas.
  Entra no backup e na leitura do MCP pelos mesmos caminhos das outras áreas (ver "Plano"). **Depende da spec 112**
  (backup único) estar na `dev`, porque as duas mexem no módulo de backup.

## Fora do escopo

- Cenário de **dispensa sem justa causa** (multa de 40%, aviso prévio, seguro-desemprego, 13º e férias da rescisão).
  Existe um caso de uso claro, mas as regras de interação com o saque-aniversário ainda não foram conferidas; fica para
  uma spec própria.
- **Lucro Presumido e MEI com regras próprias** (o usuário informa a alíquota efetiva); IRPFM (só um aviso quando a
  renda anual passar de R$ 522 mil); PLR com tabela própria (o bônus entra como valor líquido digitado); vale-transporte;
  previdência privada; custo total para a empresa.
- Compartilhar o cenário por link; valores corrigidos pela inflação; salvar mais de uma tabela de regime.
- Alterar Recebimentos ou qualquer dado existente; consultar qualquer fonte externa em tempo de execução (as tabelas são
  versionadas no código).

## A verificar (não confirmado na pesquisa)

- Redutor da Lei 15.270 também no 13º, e o INSS dos exemplos da Receita (a base de 2025 ou 2026).
- Base da multa de 40% e correção do FGTS em 2026 (TR); a estimativa de 5% ao ano é do usuário, ajustável.
- Se o 1/3 de férias entra na base do FGTS (premissa: entra).
- CNAE de TI/consultoria no Anexo III ou V pelo Fator R, e o enquadramento de TI na CPRB.
- Máximo do INSS (R$ 859,62 a 988,09 conforme a fonte; o cálculo por faixas dá 988,09).
- Os valores de exemplo do esboço eram só ilustrativos; a convenção correta é a das regras acima (o plano de saúde
  aparece como benefício só do lado que o oferece).

## Plano

Divido em fases porque a tarefa é grande; cada fase termina conferida e com o estado registrado aqui.

**Fase 1 — Domínio e testes** (feita; `src/modules/compensation/domain/`, sem tela e sem banco).
1. `parameters.ts`: tabelas de 2026 (INSS, IRRF e redutor, saque-aniversário, Simples III e V, constantes).
2. `clt.ts`: `inss`, `irrf`, `netMonthly`, `grossFromNet`, `thirteenthNet`, `vacationThirdNet`, FGTS (depósito, saldo,
   saque-aniversário).
3. `pj.ts`: pró-labore, Fator R, DAS (Simples e alíquota livre), líquido anual do PJ.
4. `comparison.ts`: valor de cada lado em H meses nos dois modos, equivalência por bisseção nos dois sentidos e a
   linha de cada item para a tabela.
5. Testes em `tests/unit/compensation-*.test.ts`, escritos antes do código (TDD): INSS no teto (988,09); IRRF de
   R$ 2.610 (zero), R$ 4.350 (zero), R$ 5.220 (385,10) e R$ 13.050 (2.561,76); líquido de R$ 13.050 (9.628,60);
   DAS de uma nota de R$ 18.270 no Anexo III (7,49%, R$ 1.368); Fator R e troca de anexo; saque-aniversário por faixa;
   a equivalência fecha (valor da CLT = valor do PJ) nos três prazos e nos dois modos; monotonia; sem solução.

**Fase 2 — Tela e navegação** (feita).
1. `areas.ts`: área `clt-pj` no grupo "Ferramentas"; `area-nav.tsx` (ícone da área e da tela); teste em `areas.test.ts`.
2. Página `src/app/clt-pj/page.tsx` (exige só a sessão), `CompensationShell` com o `AppFrame`, e a calculadora em
   componentes pequenos (`proposal-tab`, `benefits-tab`, `adjustments-tab`, `result-panel`, `result-sheet`),
   reaproveitando `KpiCard`, `Badge`, `BottomSheet`, `MoneyInput` e `premium-panel`; variantes com `tailwind-variants`.
3. Rascunho no navegador (`localStorage`, com `try/catch` e a tela correta sem ele): é a forma definitiva de guardar, depois do cancelamento da fase 3.
4. E2E `tests/e2e/clt-pj.spec.ts` (Chrome, Android e iPhone/WebKit): preencher a CLT e ver a nota; trocar para PJ e
   ver o bruto; trocar de aba e de prazo; "Só o que recebo" × "Todos os direitos"; a barra e a gaveta mostram o item "CLT × PJ";
   sem rolagem horizontal a 320 e a 390 px.
5. Guia de estilos (linha das telas de uma área e o grupo Ferramentas), `current-state.md` e este documento.

**Fase 3 — Comparações salvas** (**cancelada em 2026-11-17**; ver a decisão acima; o que segue é só registro).
Tabela `salary_comparisons` por usuário (nome único por usuário, entradas em JSON com `version`), migração, ações de
salvar, renomear, reabrir e excluir (exclusão com confirmação), lista na própria tela, backup (envelope da spec 112 e
`docs/backup-format.md`) e leitura no catálogo do MCP; sem escrita no MCP nesta spec.

## Verificação

- Fase 1: `pnpm exec tsx --test tests/unit/compensation-*.test.ts` e `pnpm check`.
- Fase 2: `pnpm check`; os testes unitários; o e2e novo e `area-navigation.spec.ts` no servidor `dev` (schema de teste) em
  Chrome, Android e iPhone/WebKit; capturas a 1280 e a 390 px; leitura da tela no navegador (sem erros no console).
- Não se verifica nada contra o holerite real do usuário: os testes comparam com contas feitas à mão sobre as tabelas
  oficiais. Diferenças de centavos para o contracheque real são esperadas (a empresa pode arredondar de outro jeito).

### Resultado da verificação (2026-11-17)

- **Unitários:** 54 aprovados (`tests/unit/compensation-clt|pj|comparison|form.test.ts`, 46, mais `areas.test.ts`, 8).
  Os valores esperados foram feitos à mão sobre as tabelas oficiais; um deles (IRRF do pró-labore de R$ 5.116, 334,67)
  estava errado na minha conta e foi corrigido depois de recalcular com outra ferramenta. `pnpm check` (lint e tipos de
  todo o projeto) sem erros.
- **E2E** `tests/e2e/clt-pj.spec.ts` (9 cenários): aprovados em Chrome, Android (Pixel 7) e iPhone 16 Plus/WebKit contra
  o `dev` na porta 3000: grupo Ferramentas e item atual na barra; estado vazio e os três prazos; no bolso menor que com
  direitos; troca de prazo e tabela item a item; VA/VR da CLT sobe a nota; partindo do PJ; campo inválido; rascunho
  depois de recarregar; sem rolagem horizontal. `area-navigation.spec.ts` e `nav-trail.spec.ts` (Chrome): 8 aprovados e
  3 pulados; **1 falha que não vem desta spec**: `nav-trail` ("a trilha mostra a tela, a posição e as cotações") não
  acha o título da posição "Porquinho", que depende dos dados da base local. Não comparei com o `HEAD` anterior.
- **Capturas** a 1280 e a 390 px (abas Proposta, Benefícios e Ajustes, faixa de baixo e folha do celular), lidas em
  tema escuro, que é o do app. Os dois pontos que pareciam erro (aba ativa trocada) eram só a transição de cor de 150 ms
  no instante da captura; conferido por `aria-selected` e cor calculada depois dela.
- **Exemplo conferido:** CLT de R$ 13.050, VA/VR de R$ 1.044 e plano de R$ 783: nota PJ de cerca de R$ 19,6 mil com
  direitos (R$ 17.013 até 1 ano, R$ 17.034 em 1 ano e R$ 17.213 em 5 anos, 5% de FGTS ao ano, Simples e 30 dias de
  férias); no bolso, R$ 14,9 mil nos primeiros 6 meses e R$ 18,2 mil em 1 ano.
- **Não feito:** o build de produção, a leitura com o holerite e o contador reais do usuário, o aparelho físico, e o
  cenário de dispensa sem justa causa (fora do escopo).

### Ajustes de 2026-11-17 (segunda rodada de testes do usuário)

- **Saque-aniversário (Sim ou Não)** nos Ajustes, com o mesmo botão de escolha da aba Proposta; padrão **Sim** (a modalidade dele). Sem ele (`fgtsBirthday: false`), o FGTS não sai da conta durante o contrato: zero em "Só o que recebo" e a nota equivalente cai; "Todos os direitos" segue pelo saldo inteiro. O FGTS na dispensa (multa de 40%) continua fora do escopo.
- **"Só na CLT e só no PJ"** virou um espelho, CLT à esquerda e PJ à direita: desconto do plano no holerite (CLT), 13º, férias e FGTS. O que a CLT dá por lei aparece travado e com o visto ("Por lei", "30 dias com 1/3, por lei", "8% ao mês, por lei"); o que o PJ oferece é preenchível (notas extras, dias de férias pagos) ou "Não há". O bloco "13º pago pelo PJ" saiu, porque agora vive aqui.
- **Rótulos:** "Todos os direitos" no lugar de "Com FGTS e direitos"; o prazo curto aparece como "6 meses" direto.
- Verificação: 51 testes unitários do cálculo e do formulário, 32 cenários e2e aprovados (2 pulados: o hover só roda onde há mouse) em Chrome, Android e iPhone; capturas a 1280, 390 e 320 px, sem rolagem horizontal na folha.

### Terceira rodada de testes do usuário (2026-11-17)

- **Uma tela só, sem "Partir de".** O formulário é "Salário e benefícios" (as abas Proposta e Benefícios saíram), com o
  bloco "Salário mensal": **CLT à esquerda e PJ à direita**. O lado **digitado por último é a origem** (`origin`, que a
  edição troca sozinha); o outro campo mostra o equivalente do prazo aberto, em azul e com ≈, e quem digita nele vira a
  origem. Cada lado tem um "bruto · líquido" mínimo: na CLT o líquido vira bruto (já existia); no PJ, **líquido é a média
  mensal de um ano estável** (nota − DAS − INSS e IRRF do pró-labore − custos − retenção), convertida em nota por
  `pjInvoiceFromNet` (bisseção, como `grossFromNet`), e o campo calculado do PJ mostra a nota ou esse líquido conforme a
  escolha dele (`computedField`).
- **Ajustes num botão na ponta oposta** ("Salário e benefícios" à esquerda e "Ajustes" à direita, `Segmented` com `spread`),
  com duas abas: **Ajustes CLT** (dependentes no imposto de renda, saque-aniversário Sim/Não, rendimento do FGTS) e
  **Ajustes PJ** (regime, alíquota, pró-labore, contador e custos fixos, dias de férias que você tira); o que vale para os
  dois lados (**prazo curto**) fica num bloco "Em comum" abaixo das abas. O desconto do plano no holerite e as notas extras
  e os dias de férias pagos do PJ continuam no bloco "Só na CLT e só no PJ", da tela principal.
- **(i) só na opção selecionada** do "O que contar" (some nas outras); abre ao passar o mouse ou ao toque.
- Largura: formulário e resultado em 6/6 no computador (antes 5/7), para caber CLT e PJ lado a lado.
- Verificação: 57 testes unitários do cálculo e do formulário (mais `areas.test.ts`), 15 cenários e2e no Chrome e os
  mesmos em Android e iPhone (2 pulados, o hover só roda com mouse), tudo aprovado; capturas a 1280 e a 390 px.

### Quarta rodada: correção da terceira (2026-11-17)

Na terceira rodada eu entendi errado o pedido do usuário. O que vale agora, e substitui o que ela dizia sobre o "Partir
de", a direção e o lugar do botão Ajustes:

- **O "Partir de Proposta CLT | Proposta PJ" volta ao topo da tela**, como na primeira entrega, e é ele que decide a
  origem (`origin`); digitar no campo calculado **não** inverte mais a direção. O campo do lado que não é a origem mostra o
  equivalente, em azul e com ≈, **só para leitura** (`readOnly`).
- **O botão "Ajustes" fica no topo da tela, à direita, na mesma linha do "Partir de"** (não dentro do painel). Apertado, ele
  troca o painel pelos ajustes (aba **Ajustes CLT** e aba **Ajustes PJ**, mais o bloco "Em comum" com o prazo curto); o
  "← Salário e benefícios" no alto do painel, ou apertar o Ajustes de novo, volta. O painel tem só "Salário e benefícios",
  sem nenhuma aba, e o resultado fica à vista enquanto se mexe nos ajustes.
- Do que a terceira rodada trouxe, **continua**: um painel só com CLT à esquerda e PJ à direita no bloco "Salário
  mensal", o "bruto · líquido" mínimo em cada lado (com o líquido do PJ como média mensal de um ano estável,
  `pjInvoiceFromNet`), os Ajustes divididos em CLT e PJ com os dependentes na CLT, e o (i) só na opção selecionada.
- Verificação: 65 testes unitários e 15 cenários e2e no Chrome, com os mesmos em Android e iPhone (2 pulados: o hover só
  roda com mouse), todos aprovados; capturas a 1280 px do topo e dos ajustes.

### Quinta rodada (2026-11-17)

- **Só o campo do lado escolhido em "Partir de".** No bloco "Salário mensal" aparece o campo da CLT ou o do PJ, nunca os
  dois (mostrar os dois, com um calculado, confundia o usuário); trocar o "Partir de" troca o campo. O equivalente do outro
  lado fica só no resultado. Saiu o campo calculado em azul (`computedField` foi removido, por não ter mais uso); o azul com ≈
  segue no líquido por mês do resultado. A dica sobre bruto e líquido do PJ só aparece com o PJ escolhido.
- **"Bruto | Líquido" com cara de botão:** um par de botões de seleção baixo e com contorno (`Segmented` com `dense`), ao lado do
  rótulo do campo, no lugar dos dois textos soltos de 10 px.
- Verificação: 56 testes unitários do cálculo e do formulário (mais `areas.test.ts`), 15 cenários e2e no Chrome, com os mesmos
  em Android e iPhone (2 pulados: o hover só roda com mouse), todos aprovados; capturas a 1280 px com a CLT e com o PJ.

### Sexta rodada (2026-11-17)

- **Ajustes abre um modal sobre a tela**, e **não troca mais o conteúdo do painel** (isso, da quarta rodada, caiu): o painel
  fica sempre em "Salário e benefícios" e o botão "Ajustes" do topo (`aria-haspopup="dialog"`) abre o modal
  (`settings-dialog.tsx`, `Dialog` do Base UI como o acerto de Gastos familiares). Dentro: aba **Ajustes CLT** e aba **Ajustes
  PJ**, o bloco "Em comum" (prazo curto) e o botão **Concluir** num rodapé que não rola; fecha também por Esc, pelo X e fora
  do modal. O miolo rola quando os ajustes passam da altura da janela (a 320 × 568 px, por exemplo).
- Verificação: 15 cenários e2e no Chrome e os mesmos em Android e iPhone (2 pulados: o hover só roda com mouse), todos
  aprovados, incluindo abrir e fechar o modal por Concluir, Esc e X, o painel intacto por baixo e o modal dentro da janela.

### Sétima rodada: o 13º proporcional nos dois modos (2026-11-17)

- **Decisão do usuário** (depois de perguntar o que cada aba conta): em "Só o que recebo", o **13º conta proporcional aos
  meses**, igual a "Todos os direitos", porque a lei o paga em dinheiro todo ano, em novembro e dezembro, mesmo no primeiro.
  Antes ele só entrava em anos completos e a aba subcontava o 13º do prazo curto. Agora o que separa os dois modos é só:
  **férias** (o descanso pago e o 1/3, só depois de 12 meses em "Só o que recebo"), **bônus** (só anos completos) e **FGTS**
  (só o saque-aniversário, se optou por ele, contra o saldo inteiro com rendimento).
- **Também no PJ:** a nota extra (o "13º" pago pelo contratante) entra proporcional antes de 1 ano em "Só o que recebo", para
  o PJ que paga 13º não ficar em desvantagem no prazo curto.
- **Efeito no exemplo** (CLT de R$ 13.050, VA/VR de R$ 1.044 e plano de R$ 783, Simples): só o cartão do prazo curto muda,
  de R$ 12.946 para cerca de R$ 13.833 em 6 meses; 1 ano (R$ 15.840) e 5 anos (R$ 15.977) ficam iguais, pois já contavam o
  13º inteiro.
- **Limite conhecido:** o 13º chega em novembro e dezembro, então o momento exato depende do mês em que o usuário começa; o
  app assume que ele chega dentro do prazo. Um campo "mês de início" deixaria exato, mas pesa no formulário; não foi feito.
- Textos do (i) das duas opções reescritos; o e2e confere que, em 6 meses, só o que recebo mostra o 13º e não mostra férias, 1/3
  nem FGTS.

### Oitava rodada: sem banco (2026-11-17)

- **A fase 3 foi cancelada.** O usuário entendeu que não precisa salvar comparações com nome: o rascunho no navegador já
  serve. Nada de tabela, migração, backup ou MCP para esta ferramenta, e o AGENTS.md segue certo ao dizer que ela não grava dados.
- **Como o rascunho é guardado hoje:** `localStorage` do navegador (chave `clt-pj-draft`), com todos os campos do formulário
  (como texto) e a escolha entre "Só o que recebo" e "Todos os direitos"; não guarda o prazo aberto nem a aba dos ajustes. É lido
  depois que a página hidrata e gravado a cada mudança, sempre com `try/catch` (sem armazenamento, a tela funciona do mesmo
  jeito). Limites que valem como decisão: fica **neste navegador e neste aparelho**, não acompanha a conta nem vai a outro
  aparelho, some se o usuário limpar os dados do site e não existe em janela privada; fica também para quem usar o mesmo navegador.

### Nona rodada: revisão independente do Codex (2026-11-18)

O usuário pediu o `/codex:review` antes do commit, "checando contas, leis, enfim tudo". Rodado somente leitura sobre uma cópia
descartável só com os 24 arquivos da tarefa. Dois achados (P2), os dois **confirmados com números** e corrigidos:

1. **A busca da nota equivalente podia devolver a segunda solução, mais cara.** O valor do PJ cresce com a nota, mas cai de
   repente em dois pontos da lei: o **Fator R** abaixo de 28% (Anexo III para o V, só com pró-labore informado) e a **retenção
   de 10% sobre dividendos** acima de R$ 50 mil por mês. A bisseção sobre a faixa inteira assumia que o valor só cresce. Caso do
   Codex, reproduzido: pró-labore de R$ 4.872, custos de R$ 348 e líquido pedido de R$ 14.790 davam nota de R$ 18.959, mas a
   menor que serve é **R$ 17.111** (a R$ 17.487 o líquido já cai para R$ 13.582). Correção: `search.ts` (`smallestAtLeast`)
   varre uma grade fina para cima e só bisseca na primeira célula em que o valor cruza o pedido, com os saltos conhecidos
   (`pjBreakpoints`, em cada ano de contrato, deslocados pelo reajuste) como pontos da grade. O custo continua baixo (de 2 a 9 ms
   por recálculo dos três prazos). Vale para as duas direções (`equivalentPj`, `equivalentClt`) e para o líquido do PJ
   (`pjInvoiceFromNet`).
2. **O limite do Simples (R$ 4,8 milhões por ano) era sinalizado em `pjNet` e perdido em `pjValue`.** Passado dele, a conta
   extrapolava a última faixa sem avisar. Correção: `Breakdown.exceedsSimplesLimit` (verdadeiro se **algum ano** do prazo passa do
   limite, também por reajuste) chega ao resultado, e a tela mostra um aviso sob o valor principal: a conta usa a última faixa,
   não vale, e a saída é a alíquota livre. Não escondi o número, para o usuário ainda poder compará-lo.

Os testes dos dois achados foram escritos antes da correção e viram falhar (busca fina contra a solução do solver; limite por
ano e com reajuste); o e2e confere o aviso a 450 mil de nota e a sua ausência a 21 mil.

### Décima rodada: segunda revisão do Codex, adversarial, focada em contas e leis (2026-11-18)

Seis achados; os cinco com erro de conta ou aviso faltando foram **reproduzidos com número e corrigidos**, cada um com teste escrito
antes. O INSS de 2026, a tabela mensal do IRRF, o INSS de 11% do pró-labore e a tabela do saque-aniversário **conferiram**, sem erro
material (o Codex deu a soma do INSS de R$ 859,64, igual à nossa).

Corrigidos:
1. **Saltos da retenção de dividendos no período parcial do bolso.** Os pontos de salto eram de um ano estável; antes de 1 ano, no
   bolso, o período fatura só os meses e cai noutra nota (R$ 76.451 contra a menor, R$ 70.335). Agora `pjBreakpoints` recebe as notas e
   os meses de cada período.
2. **13º proporcional era "13º inteiro × fração".** INSS e IRRF têm de incidir sobre o 13º proporcional de cada ano-calendário
   (R$ 10 mil de salário, 6 meses: R$ 3.913 líquidos, não R$ 3.237). Agora `thirteenthNet(bruto × meses / 12)`.
3. **"Todos os direitos" contava o FGTS sacado em dobro.** Com saque-aniversário, vale o saldo que sobrou **mais** o que foi sacado,
   sem reinvestir os saques (60 meses: R$ 76.699, não R$ 78.664).
4. **Sublimite do ISS.** Acima de R$ 3,6 milhões por ano o ISS é recolhido fora do DAS, então o aviso do limite do Simples agora
   dispara a partir daí (antes, só acima de R$ 4,8 milhões).
5. **IRPFM.** A spec previa o aviso e ele não existia: com renda anual acima de R$ 522 mil (CLT ou PJ) a tela avisa que o imposto
   mínimo pode incidir e a conta não o considera.

Registrados como **premissas ou dúvidas**, sem mudar a conta (o Codex citou fonte, mas a regra é discutível ou a escolha é do usuário):
- **Fator R e a CPP.** O Codex diz que a folha do Fator R inclui a contribuição patronal efetivamente recolhida. Nos Anexos III e V a
  CPP vai dentro do DAS (não há recolhimento separado), então a folha considerada é o pró-labore; manter assim, e **conferir com o
  contador** (ele pode contar mais coisas). O pró-labore automático é "o mínimo de 28% da nota" nessa leitura.
- **Dividendos: distribuição uniforme.** A retenção de 10% (acima de R$ 50 mil por mês) é testada sobre a média mensal do período; se o
  lucro for pago em poucos meses, a retenção pode incidir. Premissa: distribuição mensal uniforme.
- **Escrituração contábil completa** (lucro distribuído sem imposto) e **atividades sujeitas ao Fator R** (software e consultoria, a
  confirmar com o CNAE) são premissas do PJ no Simples.
- **Bolso:** o 13º chega dentro do prazo, as férias só em anos completos e o saque-aniversário cai no mês 12 (pode cair antes). **Cinco anos**
  são uma projeção com as regras e as tabelas de 2026 congeladas (TR e regras futuras não validadas).

Itens da lista "A verificar" **resolvidos** pelo Codex, com fonte: o redutor do IRRF vale também no 13º (Lei 15.270, art. 3º-A, § 3º) e o
FGTS incide sobre o 1/3 de férias gozadas (STJ). Já eram as premissas adotadas.
