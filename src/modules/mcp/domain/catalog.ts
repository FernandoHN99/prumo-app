// Quais tabelas o MCP expõe e quais não (spec 109). Cada modelo do Prisma precisa
// estar numa das duas listas: um teste quebra se aparecer um modelo sem decisão,
// para dado novo nunca ficar visível (ou escondido) por omissão.

export type AreaId = "investimentos" | "mercado" | "previdencia" | "gastos_familiares" | "recebimentos" | "saude" | "dieta" | "treinos" | "recuperacao";

export type TableDefinition = {
  /** Nome do modelo no Prisma. */
  model: string;
  area: AreaId;
  description: string;
  /** Colunas que nunca saem. */
  hide?: readonly string[];
  /** Cotações compartilhadas: só os símbolos dos ativos do usuário e o dólar. */
  quoteSymbolScoped?: true;
};

/** Concessão exigida por área, ligada pelo usuário na Configuração (spec 121); `null`: dado público. */
export const AREA_MODULES: Record<AreaId, "INVESTMENTS" | "PENSION" | "FAMILY_EXPENSES" | "INCOME" | "HEALTH" | "DIET" | "TRAINING" | "RECOVERY" | null> = {
  investimentos: "INVESTMENTS",
  mercado: "INVESTMENTS",
  // Sem tabela própria (sai por resumo_previdencia, spec 127): existe para a tela de consentimento.
  previdencia: "PENSION",
  gastos_familiares: "FAMILY_EXPENSES",
  recebimentos: "INCOME",
  saude: "HEALTH",
  dieta: "DIET",
  treinos: "TRAINING",
  recuperacao: "RECOVERY",
};

export const AREA_LABELS: Record<AreaId, string> = {
  investimentos: "Investimentos",
  mercado: "Cotações e indexadores",
  previdencia: "Previdência",
  gastos_familiares: "Gastos familiares",
  recebimentos: "Renda e horas extras",
  saude: "Saúde: remédios e doses",
  dieta: "Dieta: dietas, check-ins e peso",
  treinos: "Treinos: gasto de calorias e treinos",
  recuperacao: "Recuperação: sono, HRV, repouso e estresse",
};

export const EXPOSED_TABLES: readonly TableDefinition[] = [
  // Treinos (spec 144), sincronizados da Garmin.
  { model: "TrainingDay", area: "treinos", description: "Gasto de calorias de cada dia (total, ativas, repouso) e passos. O total já inclui os treinos." },
  { model: "TrainingActivity", area: "treinos", description: "Cada treino: tipo, data, duração, distância, calorias, frequência cardíaca e segundos em cada zona cardíaca (zone1Seconds a zone5Seconds)." },
  { model: "TrainingHeartZones", area: "treinos", description: "O início de cada zona cardíaca do usuário, em bpm; cada zona vai até o início da seguinte." },
  // Recuperação (spec 147), sincronizada da Garmin.
  {
    model: "RecoveryDay",
    area: "recuperacao",
    description:
      "Sono e recuperação de cada dia: sono em segundos e nota, HRV da noite e faixa normal (ms), frequência em repouso, mínima e máxima, estresse médio e Body Battery ao acordar. O dia de hoje ainda muda.",
  },
  // Investimentos: a carteira do usuário, mês a mês.
  { model: "Institution", area: "investimentos", description: "Instituições (bancos e corretoras) onde há contas." },
  { model: "Account", area: "investimentos", description: "Contas da carteira, cada uma numa instituição." },
  { model: "Asset", area: "investimentos", description: "Ativos acompanhados: tipo, moeda, símbolo de cotação e regras de rendimento." },
  { model: "PortfolioMonth", area: "investimentos", description: "Competências (meses) da carteira: DRAFT é o mês aberto, REVIEWED o fechado." },
  { model: "Position", area: "investimentos", description: "Posição de um ativo numa competência: quantidade, preço e valor total em reais (totalBrl)." },
  {
    model: "PositionAllocation",
    area: "investimentos",
    description: "Classificação de cada posição (classe, subclasse, duração) e o peso dela.",
  },
  {
    model: "PositionTransaction",
    area: "investimentos",
    description: "Movimentações de uma posição: saldo inicial, aporte, retirada e rendimento.",
  },
  { model: "TargetPlan", area: "investimentos", description: "Plano de metas de alocação (um só, editado no lugar): nome, tolerância em pontos percentuais e se está ativo." },
  { model: "AllocationTarget", area: "investimentos", description: "Meta de cada categoria do plano de metas, como fração de 0 a 1 do grupo (0.25 = 25%)." },
  { model: "ManualQuote", area: "investimentos", description: "Cotações digitadas pelo usuário para ativos sem cotação automática." },
  { model: "DataImport", area: "investimentos", description: "Registro das restaurações de backup feitas." },

  // Cotações e indexadores: dado de mercado, sem dono. As cotações voltam só dos símbolos do usuário.
  { model: "MarketQuote", area: "mercado", description: "Última cotação de cada símbolo dos seus ativos (e do dólar).", quoteSymbolScoped: true },
  { model: "DailyQuote", area: "mercado", description: "Histórico diário de cotações dos seus símbolos (e do dólar).", quoteSymbolScoped: true },
  { model: "RateObservation", area: "mercado", description: "Indexadores diários públicos (CDI), em percentual ao dia." },
  { model: "RateCoverage", area: "mercado", description: "Janelas de datas em que o indexador foi lido por inteiro." },
  { model: "ReferenceRate", area: "mercado", description: "Taxas de referência informativas, como a meta Selic atual (% ao ano)." },
  { model: "ReferenceRatePoint", area: "mercado", description: "Histórico da meta Selic: um ponto a cada mudança." },

  // Gastos familiares: acerto de contas com a família.
  { model: "FamilyContact", area: "gastos_familiares", description: "Pessoas dos lançamentos de Gastos familiares (contatos do dono, não contas de login)." },
  { model: "FamilySeries", area: "gastos_familiares", description: "Parcelas ou meses gerados juntos; guarda o pedido para editar a série." },
  {
    model: "FamilyEntry",
    area: "gastos_familiares",
    description: "Lançamentos de acerto: competência (dia 1 do mês), valor sempre positivo e o sinal pelo tipo (RECEIVABLE a receber, PAYABLE a pagar).",
  },

  // Recebimentos e horas extras.
  { model: "IncomeMonth", area: "recebimentos", description: "Mês de Recebimentos: entradas e saídas lançadas; total e balanço são derivados." },
  { model: "IncomePayslip", area: "recebimentos", description: "Linha de holerite: período trabalhado numa empresa dentro do mês. A Previdência conta a renda no mês em que ela é recebida, não no trabalhado (resumo_previdencia)." },
  { model: "IncomeEntry", area: "recebimentos", description: "Outras entradas do mês (renda fora do holerite) com nome e valor positivo." },
  {
    model: "IncomeDocument",
    area: "recebimentos",
    description: "Metadados dos PDFs anexados aos meses (nome, tamanho, tipo). O arquivo nunca sai.",
    hide: ["storage", "storageKey", "sha256"],
  },
  { model: "DocumentExtraction", area: "recebimentos", description: "Registro das leituras de documentos por IA (provedor, modelo, status), sem o conteúdo." },
  { model: "IncomeHourRecord", area: "recebimentos", description: "Horas de cada tipo registradas no holerite do mês." },
  {
    model: "IncomeStatement",
    area: "recebimentos",
    description: "Holerite transcrito (um por demonstrativo do mês): empresa, referência, data de pagamento e totais impressos. Só consulta: não entra nos cálculos.",
  },
  {
    model: "IncomeStatementLine",
    area: "recebimentos",
    description: "Linhas do holerite transcrito (statementId): descrição, referência, valor positivo e column (EARNING provento, DEDUCTION desconto, INFORMATIVE base ou informativo).",
  },
  { model: "OvertimeMonth", area: "recebimentos", description: "Mês de trabalho das horas extras, com os totais de horas." },
  { model: "OvertimePayment", area: "recebimentos", description: "O que um holerite pagou de horas extras de um mês de trabalho." },
  { model: "OvertimeDay", area: "recebimentos", description: "Um dia da folha de horas importada." },
  { model: "OvertimeRule", area: "recebimentos", description: "Regra das horas extras (jornada, adicionais e limites) a partir de uma competência." },

  // Saúde: remédios e as doses tomadas (spec 120).
  {
    model: "Medication",
    area: "saude",
    description: "Remédios acompanhados: dose padrão (defaultDose) e unidade (MG, MCG, G, ML, DROPS, UNITS); archivedAt preenchido = arquivado.",
    hide: ["normalizedName"],
  },
  {
    model: "MedicationDose",
    area: "saude",
    description:
      "Doses tomadas: takenAt é o instante (UTC; o dia do usuário é o de São Paulo, UTC-3), amount é a dose daquele registro na unidade do remédio e reason o motivo, se houver.",
  },

  // Dieta: o acompanhamento com o nutricionista (spec 137).
  { model: "DietPhase", area: "dieta", description: "Fases do acompanhamento (bulking, cutting, recomposição...), sem sobreposição; endDate nulo = em andamento." },
  {
    model: "DietPlan",
    area: "dieta",
    description:
      "Dietas passadas pelo profissional (label como 'D26'), com as orientações dele. kind REFEED é um high carb de um dia; endDate nulo = vale até a próxima. As refeições vêm inteiras em detalhe_dieta.",
    // O texto do PDF é longo: sai por detalhe_dieta (textoOriginal).
    hide: ["normalizedLabel", "fileKey", "sourceText"],
  },
  { model: "DietDayType", area: "dieta", description: "Tipos de dia de cada dieta (Alto, Médio, Treino...) e quantos dias cada um tem no ciclo." },
  { model: "DietMeal", area: "dieta", description: "Refeições de cada dieta; optional fica fora dos totais." },
  {
    model: "DietMealItem",
    area: "dieta",
    description: "Alimentos de cada refeição. Calorias e macros são do item inteiro, na quantidade indicada, com a fonte (referenceSource); nulos = ainda não preenchidos. dayTypeId nulo = todos os dias.",
  },
  {
    model: "DietFood",
    area: "dieta",
    description:
      "Cadastro de alimentos: cada um uma vez só, com a fonte, o código nela e calorias e macros por 100 g; gramsPerUnit e gramsPerMl convertem unidade e ml. Consulte antes de preencher uma dieta: as calorias saem daqui.",
    hide: ["normalizedName"],
  },
  { model: "DietItemFood", area: "dieta", description: "Do que cada item da dieta (itemId) é feito: gramas de cada alimento do cadastro (foodId)." },
  { model: "DietAdjustment", area: "dieta", description: "O que o profissional mudou ou respondeu sem mandar dieta nova." },
  {
    model: "DietCheckIn",
    area: "dieta",
    description: "Check-ins: peso em jejum (kg), notas de 0 a 10 e o relato, que conta como foi o período que termina nele. O número da tela (#31) é a ordem por data.",
  },
  { model: "DietPhoto", area: "dieta", description: "Dados das fotos de evolução (data e pose). O arquivo nunca sai.", hide: ["fileKey"] },
  { model: "DietEvent", area: "dieta", description: "Acontecimentos que explicam oscilações (doença, viagem, lesão...)." },
];

/** Modelos que o MCP nunca expõe, com o motivo. */
export const EXCLUDED_MODELS: Record<string, string> = {
  User: "conta de login",
  Session: "sessões de login",
  AuthAccount: "guarda a senha (hash) e tokens do login",
  Verification: "tokens de redefinição de senha",
  RateLimit: "controle interno de limite de pedidos",
  ModuleGrant: "concessões de acesso; as áreas do usuário vão em listar_tabelas",
  RoleGrant: "papéis administrativos",
  BackupImportLog: "registro operacional das importações de backup de todas as áreas (o histórico fica na Configuração)",
  QuoteSymbol: "cadastro de símbolos de todos os usuários (revelaria ativos alheios)",
  QuoteRefreshRun: "operacional do job de cotações, de todos os usuários",
  QuoteRefreshResult: "operacional do job de cotações, de todos os usuários",
  McpClient: "credenciais do próprio MCP",
  McpConnection: "credenciais do próprio MCP",
  McpAuthorizationCode: "credenciais do próprio MCP",
  PortfolioUndoEntry: "desfazer operacional das telas (dez minutos); o MCP não tem desfazer",
  UserChangeMark: "marca interna de mudança dos dados, que a tela consulta para se atualizar (spec 122)",
};
