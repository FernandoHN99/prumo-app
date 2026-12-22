import { z } from "zod";

import {
  snapshotMonths,
  snapshotPositions,
  snapshotTargetPlan,
  snapshotTransactions,
} from "@/modules/mcp/application/change-report";
import { confirmationField, ToolInputError, type ToolContext, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner, INVESTMENT_SCREENS, refreshScreens, withChanges, writeOutput } from "@/modules/mcp/application/write-kit";
import {
  addPositionSchema,
  editPositionSchema,
  liquidationSchema,
  removePositionSchema,
  saveQuotesSchema,
  setMonthOpenSchema,
  targetPlanSchema,
  transactionRemovalSchema,
  transactionSchema,
  transactionUpdateSchema,
} from "@/modules/portfolio/application/edit-input";
import { addPosition, cloneLatestMonth, editPosition, removePosition, setMonthOpen, updateMonthQuotes } from "@/modules/portfolio/application/month-editing";
import { ensureMonthsUpToDate } from "@/modules/portfolio/application/month-rollover";
import { addTransaction, liquidatePosition, removeTransaction, updateTransaction } from "@/modules/portfolio/application/position-transactions";
import { ensureDefaultTargetPlan, saveTargetPlan } from "@/modules/portfolio/application/target-plan-editing";
import { checkTicker } from "@/modules/quotes/application/check-ticker";
import { ASSET_KINDS } from "@/modules/portfolio/domain/asset-kinds";
import { getPortfolioDb } from "@/modules/portfolio/application/portfolio-db";

// Ferramentas de escrita de Investimentos (spec 111). Cada uma chama a mesma função da camada
// `application/` que a Server Action da tela chama, com o mesmo esquema de entrada: as regras (mês aberto,
// rateio que soma 100%, classificação fixa, vencimento, duplicados) são as da tela. Nenhuma grava direto
// no banco. Dinheiro em reais como texto ('1234.50'); datas 'AAAA-MM-DD'; ids vêm de consultar_tabela.

/**
 * A primeira etapa das ferramentas que apagam lê com o cliente comum do MCP, que não confere a área: confere aqui
 * que Investimentos está ligada para este usuário (spec 121), como as demais leituras e gravações já fazem.
 */
async function ensureInvestmentsOn(context: ToolContext) {
  await asOwner(context, async () => {
    await getPortfolioDb();
  });
}

function positionsOf(context: ToolContext, monthId: string) {
  return { posicoes: () => snapshotPositions(context.db, monthId), movimentacoes: () => snapshotTransactions(context.db, monthId) };
}

/** Grava com o relatório de posições e movimentações da competência. */
async function inMonth<T>(context: ToolContext, monthId: string, message: string, operation: () => Promise<T>, extra?: (result: T) => Record<string, unknown>) {
  const { result, changes } = await asOwner(context, () => withChanges(positionsOf(context, monthId), operation));
  await refreshScreens(INVESTMENT_SCREENS);
  return writeOutput(message, changes, extra?.(result));
}

async function describePosition(context: ToolContext, monthId: string, positionId: string) {
  await ensureInvestmentsOn(context);
  const positions = await snapshotPositions(context.db, monthId);
  const position = positions.get(positionId);

  if (!position) {
    throw new ToolInputError("Posição não encontrada nesta competência. Confira os ids com consultar_tabela (positions).");
  }

  const transactions = [...(await snapshotTransactions(context.db, monthId)).values()].filter((row) => row.posicaoId === positionId);
  return { position, transactions };
}

const addPositionTool: ToolDefinition = {
  name: "incluir_posicao",
  title: "Incluir posição",
  access: "write",
  description:
    "Inclui uma posição na competência aberta, como o botão 'Incluir' das Posições. Conta: addition.accountId (existente) ou addition.newAccount (instituição existente por institutionId, ou nova por institutionName, e o name da conta). Ativo: addition.assetId (existente) ou addition.newAsset. 'value' é a quantidade (ou o valor em reais com valueKind='amount'); initialKind OPENING (saldo inicial, padrão) ou CONTRIBUTION (aporte). Em ativo cotado em dólar, addition.initialAmountUsd é o custo total em US$ do movimento inicial (e initialExchangeRateBrl, opcional, o câmbio); sem ele, o US$ é estimado pelo câmbio do dia da operação. 'allocations' é o rateio completo por classe, subclasse e prazo, e os weightPercent somam 100. Ativo novo com ticker exige quoteCheckToken de verificar_ticker; sem ticker, informe manualPriceBrl. Confira antes com consultar_tabela (positions, assets, accounts) se a posição já existe.",
  schema: addPositionSchema,
  async run(args: z.infer<typeof addPositionSchema>, context) {
    return inMonth(context, args.monthId, "Posição incluída.", () => addPosition(args));
  },
};

const editPositionTool: ToolDefinition = {
  name: "editar_posicao",
  title: "Editar posição",
  access: "write",
  description:
    "Edita os atributos de uma posição da competência aberta (estratégia, rateio e dados do ativo: nome, liquidez, vencimento, tipo). Não muda quantidade nem saldo: isso se faz com registrar_movimentacao. 'allocations' é o rateio completo (os pesos somam 100).",
  schema: editPositionSchema,
  async run(args: z.infer<typeof editPositionSchema>, context) {
    return inMonth(context, args.monthId, "Posição salva.", () => editPosition(args));
  },
};

const removePositionInput = removePositionSchema.extend({ confirmacao: confirmationField });
const removePositionTool: ToolDefinition = {
  name: "remover_posicao",
  title: "Remover posição",
  access: "write",
  destructive: true,
  description:
    "Remove uma posição da competência aberta, com as movimentações dela. Funciona em duas etapas: a primeira chamada não grava e devolve o resumo e um codigo_de_confirmacao; mostre o resumo ao usuário e, só se ele confirmar, chame de novo com os mesmos argumentos e confirmacao=<código>.",
  schema: removePositionInput,
  async preview(args: z.infer<typeof removePositionInput>, context) {
    const { position, transactions } = await describePosition(context, args.monthId, args.positionId);
    return { resumo: { acao: "Remover a posição e as movimentações dela desta competência", posicao: position, movimentacoesQueSaemJuntas: transactions } };
  },
  async run(args: z.infer<typeof removePositionInput>, context) {
    return inMonth(context, args.monthId, "Posição removida.", () => removePosition({ monthId: args.monthId, positionId: args.positionId }));
  },
};

const saveQuotesTool: ToolDefinition = {
  name: "salvar_cotacoes_manuais",
  title: "Salvar cotações manuais",
  access: "write",
  description:
    "Grava cotações digitadas (símbolo → valor em reais) na competência aberta e recalcula as posições. É o 'Salvar cotações' da tela; não consulta provedores.",
  schema: saveQuotesSchema,
  async run(args: z.infer<typeof saveQuotesSchema>, context) {
    return inMonth(context, args.monthId, "Cotações salvas e posições recalculadas.", () => updateMonthQuotes(args));
  },
};

const setMonthOpenInput = setMonthOpenSchema.extend({ confirmacao: confirmationField });
const setMonthOpenTool: ToolDefinition = {
  name: "definir_mes_aberto",
  title: "Abrir ou fechar competência",
  access: "write",
  destructive: true,
  description:
    "Abre (open=true) ou fecha (open=false) a competência para edição. Competência fechada não aceita inclusões nem correções. Fechar pede as duas etapas (resumo + codigo_de_confirmacao); abrir é direto.",
  schema: setMonthOpenInput,
  requiresConfirmation: (args: z.infer<typeof setMonthOpenInput>) => !args.open,
  async preview(args: z.infer<typeof setMonthOpenInput>, context) {
    await ensureInvestmentsOn(context);
    const months = await snapshotMonths(context.db);
    const month = months.get(args.monthId);

    if (!month) {
      throw new ToolInputError("Competência não encontrada. Confira o id com consultar_tabela (portfolio_months).");
    }

    return { resumo: { acao: "Fechar a competência: ela deixa de aceitar edições até ser reaberta", competencia: month } };
  },
  async run(args: z.infer<typeof setMonthOpenInput>, context) {
    const { changes } = await asOwner(context, () =>
      withChanges({ competencias: () => snapshotMonths(context.db) }, () => setMonthOpen({ monthId: args.monthId, open: args.open })),
    );
    await refreshScreens(INVESTMENT_SCREENS);
    return writeOutput(args.open ? "Competência aberta para edição." : "Competência fechada.", changes);
  },
};

const noArguments = z.object({});

const cloneMonthTool: ToolDefinition = {
  name: "criar_competencia_a_partir_da_anterior",
  title: "Criar competência a partir da anterior",
  access: "write",
  description: "Cria a competência seguinte copiando a mais recente (posições, saldos e rateios), como 'Nova competência' da tela. Sem argumentos.",
  schema: noArguments,
  async run(_args, context) {
    const { result, changes } = await asOwner(context, () => withChanges({ competencias: () => snapshotMonths(context.db) }, () => cloneLatestMonth()));
    await refreshScreens(INVESTMENT_SCREENS);
    return writeOutput("Competência criada a partir da anterior.", changes, { competencia: result.referenceDate.toISOString().slice(0, 7) });
  },
};

const rolloverTool: ToolDefinition = {
  name: "virar_mes",
  title: "Virar o mês",
  access: "write",
  description:
    "Vira o mês: fecha cada mês encerrado que nunca foi fechado, pela última cotação até o último dia e o rendimento até o fim do mês, e cria as competências que faltam até o mês corrente (ou a primeira de uma carteira nova). O job agendado já faz isso sozinho; um mês reaberto à mão não é fechado. Sem argumentos; sem nada a fazer, não muda nada.",
  schema: noArguments,
  async run(_args, context) {
    const { result, changes } = await asOwner(context, () => withChanges({ competencias: () => snapshotMonths(context.db) }, () => ensureMonthsUpToDate()));

    if (result.state === "unavailable") {
      throw new ToolInputError(result.message);
    }

    await refreshScreens(INVESTMENT_SCREENS);
    return writeOutput("Competências conferidas.", changes, { situacao: result.state });
  },
};

const addTransactionTool: ToolDefinition = {
  name: "registrar_movimentacao",
  title: "Registrar movimentação",
  access: "write",
  description:
    "Registra um aporte (CONTRIBUTION), uma retirada (WITHDRAWAL) ou um rendimento (INCOME) numa posição da competência aberta, como o 'Movimentar' da tela. 'amountBrl' é sempre positivo; o saldo da posição é recalculado. Em ativo cotado em dólar (ETF e ação dos EUA, baseCurrency USD), informe também transaction.amountUsd (valor total da operação em US$, como no recibo da corretora; é o dado que bate com o rendimento em dólar da corretora) e, se tiver, transaction.exchangeRateBrl (R$ por US$). Com amountUsd e amountBrl, o câmbio é amountBrl ÷ amountUsd e fica como informado; só com amountUsd, amountBrl pode ir vazio e sai do câmbio da data (daily_quotes), marcado como estimado, e o app mostra o câmbio usado; só com amountBrl (fluxo antigo), o US$ é estimado pelo câmbio da data e o rendimento em dólar fica aproximado. Antes de repetir uma chamada que falhou por conexão, confira com consultar_tabela (position_transactions) se ela já foi gravada.",
  schema: transactionSchema,
  async run(args: z.infer<typeof transactionSchema>, context) {
    return inMonth(context, args.monthId, "Movimentação registrada.", () => addTransaction(args));
  },
};

const updateTransactionTool: ToolDefinition = {
  name: "corrigir_movimentacao",
  title: "Corrigir movimentação",
  access: "write",
  description:
    "Corrige uma movimentação da competência aberta, no lugar (tipo, data, quantidade, preço, valor, observação). O saldo é recalculado. Em ativo cotado em dólar, aceita transaction.amountUsd (valor total em US$ do recibo) e transaction.exchangeRateBrl (R$ por US$), com as mesmas regras do registrar_movimentacao. Sem eles, o US$ e o câmbio já gravados ficam se dia, quantidade e valor em reais não mudaram; senão o US$ volta a ser estimado pelo câmbio da data. Um saldo inicial (OPENING) também aceita o custo em US$. Cada gravação devolve valorUsd, cambioBrl e a origem de cada um (INFORMED ou ESTIMATED).",
  schema: transactionUpdateSchema,
  async run(args: z.infer<typeof transactionUpdateSchema>, context) {
    return inMonth(context, args.monthId, "Movimentação corrigida.", () => updateTransaction(args));
  },
};

const removeTransactionInput = transactionRemovalSchema.extend({ confirmacao: confirmationField });
const removeTransactionTool: ToolDefinition = {
  name: "apagar_movimentacao",
  title: "Apagar movimentação",
  access: "write",
  destructive: true,
  description:
    "Apaga uma movimentação da competência aberta e desfaz o efeito dela no saldo. Duas etapas: a primeira chamada devolve o resumo e um codigo_de_confirmacao sem gravar; repita com os mesmos argumentos e confirmacao=<código> só depois do 'sim' do usuário.",
  schema: removeTransactionInput,
  async preview(args: z.infer<typeof removeTransactionInput>, context) {
    await ensureInvestmentsOn(context);
    const transaction = (await snapshotTransactions(context.db, args.monthId)).get(args.transactionId);

    if (!transaction) {
      throw new ToolInputError("Movimentação não encontrada nesta competência. Confira o id com consultar_tabela (position_transactions).");
    }

    return { resumo: { acao: "Apagar a movimentação e refazer o saldo da posição", movimentacao: transaction } };
  },
  async run(args: z.infer<typeof removeTransactionInput>, context) {
    return inMonth(context, args.monthId, "Movimentação apagada.", () => removeTransaction({ monthId: args.monthId, transactionId: args.transactionId }));
  },
};

const liquidateInput = liquidationSchema.extend({ confirmacao: confirmationField });
const liquidateTool: ToolDefinition = {
  name: "liquidar_posicao",
  title: "Liquidar posição",
  access: "write",
  destructive: true,
  description:
    "Liquida uma posição da competência aberta com uma retirada total na data e no valor informados (zera o saldo). Duas etapas: a primeira chamada devolve o resumo e um codigo_de_confirmacao sem gravar; repita com os mesmos argumentos e confirmacao=<código> só depois do 'sim' do usuário.",
  schema: liquidateInput,
  async preview(args: z.infer<typeof liquidateInput>, context) {
    const { position } = await describePosition(context, args.monthId, args.liquidation.positionId);
    return {
      resumo: {
        acao: "Liquidar a posição com uma retirada total",
        posicao: position,
        retirada: { data: args.liquidation.occurredOn, valorBrl: args.liquidation.amountBrl },
      },
    };
  },
  async run(args: z.infer<typeof liquidateInput>, context) {
    return inMonth(context, args.monthId, "Posição liquidada.", () => liquidatePosition({ monthId: args.monthId, liquidation: args.liquidation }));
  },
};

const targetPlanTool: ToolDefinition = {
  name: "salvar_metas_alocacao",
  title: "Salvar metas de alocação",
  access: "write",
  description:
    "Salva as metas de alocação do plano ativo (um só, editado no lugar). 'targets' tem de listar TODAS as metas do plano (key como em allocation_targets.key, percent em %): chave faltando ou sobrando é recusada, e cada grupo tem de somar 100. 'tolerance' é a tolerância em pontos percentuais (0 a 20). 'periodStart' (opcional, \"AAAA-MM\") é o início de 'Tudo' na Visão geral e do histórico da Projeção; null volta à primeira competência; sem ele, não muda. A moeda sobre o total é calculada pelas metas das classes, e o valor enviado para ela é ignorado. Leia antes o plano atual com consultar_tabela (target_plans, allocation_targets).",
  schema: targetPlanSchema,
  async run(args: z.infer<typeof targetPlanSchema>, context) {
    const { changes } = await asOwner(context, () => withChanges({ metas: () => snapshotTargetPlan(context.db) }, () => saveTargetPlan(args)));
    await refreshScreens(INVESTMENT_SCREENS);
    return writeOutput("Metas salvas. Elas passam a valer em todas as análises.", changes);
  },
};

const defaultTargetsTool: ToolDefinition = {
  name: "criar_metas_padrao",
  title: "Criar as metas padrão",
  access: "write",
  description:
    "Cria o plano de metas quando ainda não existe nenhum ativo: as categorias da competência mais recente, divididas em partes iguais dentro de cada grupo. É só um ponto de partida, não uma recomendação; ajuste depois com salvar_metas_alocacao. Se já houver um plano ativo, nada muda. Sem argumentos.",
  schema: noArguments,
  async run(_args, context) {
    const { result, changes } = await asOwner(context, () => withChanges({ metas: () => snapshotTargetPlan(context.db) }, () => ensureDefaultTargetPlan()));

    if (result === "no-positions") {
      throw new ToolInputError("Ainda não há posições classificadas para montar as metas. Inclua as posições antes.");
    }

    if (result === "created") {
      await refreshScreens(INVESTMENT_SCREENS);
    }

    return writeOutput(result === "created" ? "Metas padrão criadas." : "Já existe um plano de metas ativo: nada mudou.", changes);
  },
};

const tickerInput = z.object({
  monthId: z.string().uuid().describe("Id da competência aberta em que o ativo será incluído."),
  kind: z.enum(ASSET_KINDS).describe("Tipo do ativo (os mesmos valores de assets/newAsset.kind)."),
  ticker: z.string().trim().min(1).max(120),
  coinId: z.string().trim().min(1).max(120).optional().describe("Cripto: id da moeda no CoinGecko, quando há mais de uma com o mesmo símbolo. Tesouro: o coinId de listar_titulos_tesouro."),
});

const checkTickerTool: ToolDefinition = {
  name: "verificar_ticker",
  title: "Verificar ticker",
  access: "write",
  description:
    "Confere um ticker novo no provedor de cotações e devolve o preço de hoje e um 'token' para usar em incluir_posicao (addition.newAsset.quoteCheckToken). Consome a cota dos provedores (Alpha Vantage: 25 por dia): use só para ativo novo, uma vez por ticker.",
  schema: tickerInput,
  async run(args: z.infer<typeof tickerInput>, context) {
    const response = await asOwner(context, () => checkTicker(args));
    return { payload: response };
  },
};

export const INVESTMENT_WRITE_TOOLS: readonly ToolDefinition[] = [
  addPositionTool,
  editPositionTool,
  removePositionTool,
  saveQuotesTool,
  setMonthOpenTool,
  cloneMonthTool,
  rolloverTool,
  addTransactionTool,
  updateTransactionTool,
  removeTransactionTool,
  liquidateTool,
  targetPlanTool,
  defaultTargetsTool,
  checkTickerTool,
];
