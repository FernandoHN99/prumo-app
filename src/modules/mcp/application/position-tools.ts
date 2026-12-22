import { z } from "zod";

import { isCompetence } from "@/lib/competence";
import { assertModuleAccess } from "@/modules/access/application/module-access";
import { cents } from "@/modules/mcp/application/investment-views";
import { ToolInputError, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner } from "@/modules/mcp/application/write-kit";
import { getPortfolioMonths } from "@/modules/portfolio/application/get-portfolio-months";
import { getPositionHistory, type PositionHistoryView } from "@/modules/portfolio/application/get-position-history";
import { getPortfolioDb } from "@/modules/portfolio/application/portfolio-db";
import { monthKey, type HistorySlot, type HistoryStep } from "@/modules/portfolio/domain/position-history";
import { calendarDay, toDateKey } from "@/modules/quotes/domain/calendar";
import { getTreasuryCatalog, TREASURY_SOURCE_URL } from "@/modules/quotes/domain/treasury";
import { describeProviderError } from "@/modules/quotes/infrastructure/http";
import { readTreasuryBook } from "@/modules/quotes/infrastructure/treasury";

// Leituras de Investimentos que só a tela tinha (spec 148): a página de uma posição e a lista de títulos do Tesouro.
// Dinheiro vai como texto com duas casas; cotação, quantidade e percentual, como número.

const money = (value: number | null | undefined) => (value === null || value === undefined ? null : cents(value));
const percent = (value: number | null | undefined) => (value === null || value === undefined ? null : Number(value.toFixed(2)));

const positionInput = z.strictObject({
  accountId: z.string().uuid().describe("Id da conta (positions.accountId)."),
  assetId: z.string().uuid().describe("Id do ativo (positions.assetId)."),
  mes: z.string().refine(isCompetence, "competência 'AAAA-MM'").optional().describe("Competência 'AAAA-MM'. Sem ela, a mais recente em que a posição existe."),
  contas: z.enum(["esta", "todas"]).optional().describe("'esta' (padrão) ou 'todas': o mesmo ativo somado em todas as contas."),
});

const MAX_TRANSACTIONS = 200;
const COST_SOURCES = { estimated: "estimado pela cotação de cada mês", known: "pelas compras registradas", opening: "o saldo inicial conta como aplicação" } as const;
const USD_REASONS = {
  "no-movements": "Sem movimentações para calcular o custo em dólar.",
  "missing-usd": "Há movimentação sem valor em dólar e sem câmbio na data.",
  "no-rate": "Sem câmbio do dólar na competência.",
} as const;

export function stepForMcp(step: HistoryStep) {
  return {
    desde: step.fromMonth,
    variacao: money(step.changeBrl),
    variacao_pct: percent(step.changePercent),
    pela_cotacao: money(step.priceEffectBrl),
    aportes_e_retiradas: money(step.flowBrl),
    rendimento_incorporado: money(step.capitalizedIncomeBrl),
    transferencias_internas: money(step.internalBrl),
    saldo_inicial: money(step.openingBrl),
    sem_explicacao: money(step.unexplainedBrl),
    // Inclui o que não ficou na posição (dividendo em dinheiro), por isso não entra na conta da variação.
    rendimento_recebido: money(step.incomeBrl),
  };
}

function slotForMcp(slot: HistorySlot) {
  if (slot.kind === "missing") return { mes: slot.month, situacao: "sem competência" };
  if (slot.kind === "absent") return { mes: slot.month, situacao: "fora da carteira" };

  return {
    mes: slot.month,
    situacao: slot.liquidated ? "liquidada" : "na carteira",
    quantidade: slot.quantity,
    cotacao_brl: slot.priceBrl,
    valor: money(slot.valueBrl),
    parte_da_carteira_pct: percent(slot.share),
    aplicado: money(slot.appliedBrl),
    rendimento_acumulado: money(slot.gainBrl),
  };
}

function usdForMcp(usd: PositionHistoryView["usd"]) {
  if (!usd) return null;
  if (!usd.ok) return { mensagem: USD_REASONS[usd.reason] };

  const result = usd.performance;
  return {
    custo_usd: money(result.costUsd),
    valor_usd: money(result.valueUsd),
    rendimento_do_ativo_usd: money(result.assetGainUsd),
    rendimento_do_ativo_pct: percent(result.assetGainPercent),
    cambio_medio: result.averageRate,
    cambio_atual: result.currentRate,
    rendimento_total_brl: money(result.totalGainBrl),
    efeito_do_dolar_brl: money(result.fxOpenBrl),
    realizado_usd: money(result.realizedUsd),
    realizado_brl: money(result.realizedBrl),
    efeito_do_dolar_no_realizado_brl: money(result.fxRealizedBrl),
    usa_cambio_estimado: result.approximate,
  };
}

function automaticForMcp(automatic: PositionHistoryView["cdi"]) {
  return (
    automatic && {
      desde: automatic.start,
      ate: automatic.through,
      base: money(automatic.baseBrl),
      rendimento_bruto_no_mes: money(automatic.incomeBrl),
      saldo: money(automatic.balanceBrl),
      erro: automatic.error,
      projecao: automatic.projection && {
        ate: automatic.projection.until,
        no_vencimento: automatic.projection.toMaturity,
        dias_uteis: automatic.projection.businessDays,
        saldo_bruto_estimado: money(automatic.projection.balanceBrl),
      },
    }
  );
}

const positionDetail: ToolDefinition = {
  name: "detalhe_posicao",
  title: "Posição: histórico, rendimento e dólar",
  description: `O mesmo cálculo da página de uma posição (um ativo numa conta): valor, aplicado, preço médio, rendimento acumulado e realizado, o que mudou no mês, o histórico mês a mês, as movimentações (as ${MAX_TRANSACTIONS} mais recentes), a cotação de fechamento de cada mês e, quando houver, o rendimento em dólar (ativos cotados em dólar) e o automático com a projeção (CDI e prefixado, bruta e estimada). Em 'no_mes', a variação é a soma de cotação, aportes e retiradas, rendimento incorporado, transferências internas, saldo inicial e o que ficou sem explicação; rendimento_recebido inclui o que saiu da posição em dinheiro. O bloco 'somente_desta_conta' é sempre da conta pedida, mesmo com contas='todas'. Use em vez de recalcular por positions e position_transactions. accountId e assetId vêm de consultar_tabela (positions). Dinheiro em reais volta como texto com duas casas. Exige Investimentos.`,
  schema: positionInput,
  async run(args: z.infer<typeof positionInput>, context) {
    const found = await asOwner(context, async () => {
      const db = await getPortfolioDb();
      const rows = db
        ? await db.position.findMany({ where: { accountId: args.accountId, assetId: args.assetId }, orderBy: { portfolioMonth: { referenceDate: "asc" } }, select: { portfolioMonth: { select: { referenceDate: true } } } })
        : [];
      const held = rows.map((row) => monthKey(row.portfolioMonth.referenceDate));

      if (held.length === 0) {
        throw new ToolInputError("Posição não encontrada. Confira accountId e assetId com consultar_tabela (positions).");
      }

      const month = args.mes ?? held.at(-1)!;
      const months = await getPortfolioMonths();
      const selected = months.find((entry) => entry.month === month) ?? null;

      if (!selected) {
        throw new ToolInputError(`Não há competência em ${month}. A posição existe em: ${held.join(", ")}.`);
      }

      return getPositionHistory({ accountId: args.accountId, assetId: args.assetId, months, selected });
    });

    if (!found) {
      throw new ToolInputError("Posição não encontrada. Confira accountId e assetId com consultar_tabela (positions).");
    }

    // O ativo que só existe numa conta não tem o recorte "todas": as duas visões são a mesma.
    const scope = args.contas === "todas" ? (found.all ?? found.account) : found.account;
    const { summary } = scope;
    const current = summary.current;
    const gain = summary.gainBrl ?? null;

    return {
      payload: {
        ativo: { id: found.assetId, nome: found.assetName, ticker: found.ticker, moeda: found.baseCurrency, vencimento: found.maturityDate, liquidez: found.liquidity },
        conta: { id: found.accountId, instituicao: found.institutionName, nome: found.accountName },
        recorte: args.contas ?? "esta",
        outras_contas: found.otherAccounts.map((other) => ({ accountId: other.accountId, instituicao: other.label, de: other.firstMonth, ate: other.lastMonth })),
        mes: found.selectedMonth,
        mes_fechado: found.monthStatus === "REVIEWED",
        posicao: current
          ? {
              quantidade: current.quantity,
              cotacao_brl: current.priceBrl,
              valor: money(current.valueBrl),
              valor_usd: found.usdRate ? money(current.valueBrl / found.usdRate) : null,
              parte_da_carteira_pct: percent(current.share),
              liquidada_em: current.liquidatedOn,
              estrategia: current.strategy,
              classificacao: current.allocations.map((part) => ({ classe: part.assetClass, subclasse: part.subclass, prazo: part.duration, peso_pct: percent(part.weight), valor: money(part.valueBrl) })),
            }
          : { mensagem: `A posição não está na carteira em ${found.selectedMonth}.` },
        resultado: {
          aplicado: money(summary.appliedBrl),
          preco_medio_brl: summary.averagePriceBrl,
          origem_do_custo: summary.costSource ? COST_SOURCES[summary.costSource] : null,
          rendimento_acumulado: money(gain),
          rendimento_acumulado_pct: gain !== null && summary.appliedBrl ? percent((gain / summary.appliedBrl) * 100) : null,
          realizado: money(current?.realizedBrl),
          primeiro_mes: summary.firstMonth,
          meses_na_carteira: summary.heldMonths,
        },
        no_mes: summary.monthStep ? stepForMcp(summary.monthStep) : null,
        // Os três são só desta conta, também no recorte de todas (a tela faz o mesmo).
        somente_desta_conta: {
          em_dolar: usdForMcp(found.usd),
          rendimento_automatico: automaticForMcp(found.cdi),
          taxas: found.rate?.parts.map((part) => ({ indexador: part.indexer === "CDI" ? "% do CDI" : "% ao ano (prefixado)", taxa: part.percent, peso_pct: percent(part.weight * 100) })) ?? [],
        },
        historico: scope.slots.map(slotForMcp),
        movimentacoes_no_total: scope.transactions.length,
        movimentacoes: scope.transactions.slice(0, MAX_TRANSACTIONS).map((entry) => ({
          // O rendimento automático é calculado, não uma movimentação gravada: não tem id para corrigir ou apagar.
          id: entry.automatic ? null : entry.id,
          data: entry.occurredOn,
          tipo: entry.kind,
          automatica: entry.automatic === true,
          transferencia_interna: entry.transferId !== null,
          instituicao: entry.accountLabel,
          quantidade: entry.quantity,
          cotacao_brl: entry.unitPriceBrl,
          valor: money(entry.amountBrl),
          valor_usd: money(entry.amountUsd),
          nota: entry.note,
        })),
        cotacoes: found.prices?.points.map((point) => ({ mes: point.month, dia: point.day, brl: point.valueBrl, usd: point.valueUsd, mes_em_curso: point.open })) ?? null,
      },
    };
  },
};

const treasuryInput = z.strictObject({
  busca: z.string().trim().min(1).max(60).optional().describe("Parte do nome, como 'IPCA' ou 'Selic 2031'."),
});

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const treasuryList: ToolDefinition = {
  name: "listar_titulos_tesouro",
  title: "Títulos do Tesouro Direto",
  description:
    "Os títulos do Tesouro Direto ainda não vencidos, com o preço unitário de mercado mais recente, dos dados abertos do Tesouro: a mesma lista da tela ao incluir um título. Para incluir um, passe 'ticker' e 'coinId' da linha escolhida a verificar_ticker, com kind='treasury'. Exige Investimentos.",
  schema: treasuryInput,
  async run(args: z.infer<typeof treasuryInput>, context) {
    await asOwner(context, () => assertModuleAccess("INVESTMENTS"));

    let bonds;
    try {
      bonds = getTreasuryCatalog(await readTreasuryBook(), toDateKey(calendarDay(new Date())));
    } catch (error) {
      throw new ToolInputError(`Não foi possível carregar os títulos do Tesouro. ${describeProviderError(error).message}`);
    }

    const words = plain(args.busca ?? "").split(/\s+/).filter(Boolean);
    const rows = bonds.filter((bond) => words.every((word) => plain(`${bond.name} ${bond.maturityDate}`).includes(word)));

    return {
      rows: rows.length,
      payload: {
        fonte: TREASURY_SOURCE_URL,
        total: rows.length,
        titulos: rows.map((bond) => ({ nome: bond.name, vencimento: bond.maturityDate, preco: money(bond.valueBrl), data_do_preco: bond.quoteDate, ticker: bond.symbol, coinId: bond.providerId })),
      },
    };
  },
};

export const POSITION_READ_TOOLS: readonly ToolDefinition[] = [positionDetail, treasuryList];
