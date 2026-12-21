import type { Decimal } from "@/core/decimal";
import type { PortfolioMonthsRepository } from "@/modules/portfolio/application/ports/month-rollover";
import type { StoredTransactionKind } from "@/modules/portfolio/domain/position-transactions";
import type { AssetCurrent, AssetState } from "@/modules/portfolio/domain/asset-attributes";
import type { UsdValues } from "@/modules/portfolio/application/usd-transactions";
import type { MonthQuoteValue } from "@/modules/quotes/application/month-quote-values";
import type { VerifiedTicker } from "@/modules/quotes/application/check-ticker";

// Portas da edição da carteira (spec 142, F4): o que os casos de uso de incluir, editar, remover, cotar à mão, clonar,
// abrir/fechar e desfazer precisam. Cada implementação já está presa a um usuário e à transação da unidade de trabalho.

export type EditableMonth = { id: string; referenceDate: Date; status: "DRAFT" | "REVIEWED"; closedAt: Date | null };

/** Fotografia da competência para o desfazer: o formato é do adaptador, o caso de uso só a guarda e a devolve. */
export type MonthSnapshot = object;

/** Cadastros criados junto com uma inclusão, que o desfazer remove se nada mais os usar. */
export type CreatedEntities = { institutionIds: string[]; accountIds: string[]; assetIds: string[]; dailyQuoteIds: string[] };

export type UndoEntry =
  | { kind: "restore"; monthId: string; snapshot: MonthSnapshot; fingerprint: string; created?: CreatedEntities; assets?: AssetState[] }
  | { kind: "delete-month"; monthId: string; fingerprint: string };

export type AllocationRow = { assetClass: string; subclass: string; duration: string; weight: Decimal; ratePercent: Decimal | null };

export interface EditableMonthsRepository {
  /** Uma virada, clonagem ou restauração de cada vez (spec 117). */
  lockRollover(): Promise<void>;
  /** Trava as competências até o fim da transação (spec 117). */
  lock(monthIds: readonly string[]): Promise<void>;
  findById(id: string): Promise<EditableMonth | null>;
  findLatest(): Promise<{ id: string; referenceDate: Date } | null>;
  setStatus(id: string, status: "DRAFT" | "REVIEWED", closedAt: Date | null): Promise<void>;
  create(referenceDate: Date): Promise<string>;
}

export interface MonthUndoRepository {
  snapshot(month: { id: string; referenceDate: Date }): Promise<MonthSnapshot>;
  fingerprint(snapshot: MonthSnapshot): string;
  restore(month: { id: string; referenceDate: Date }, snapshot: MonthSnapshot): Promise<void>;
  /** Guarda a entrada por dez minutos (spec 117); devolve o token. */
  save(entry: UndoEntry): Promise<string | undefined>;
  /** A entrada do usuário, ou nula se for de outro, vencida ou já usada. */
  read(token: string): Promise<UndoEntry | null>;
  consume(token: string): Promise<boolean>;
  removeUnusedCreated(created: CreatedEntities): Promise<void>;
  /** Apaga a competência criada pela clonagem e as cotações que o usuário digitou nela. */
  deleteMonth(month: { id: string; referenceDate: Date }): Promise<void>;
}

export type PositionForEdit = {
  id: string;
  assetId: string;
  openingQuantity: Decimal;
  calculationStartDate: Date | null;
  allocations: { assetClass: string; subclass: string; duration: string }[];
};

export type ClonablePosition = {
  accountId: string;
  assetId: string;
  quantity: Decimal;
  unitPriceBrl: Decimal | null;
  exchangeRateBrl: Decimal | null;
  totalBrl: Decimal;
  strategy: string | null;
  asset: { quoteSymbol: string | null; autoIncome: boolean };
  allocations: AllocationRow[];
};

export type NewPosition = {
  monthId: string;
  accountId: string;
  assetId: string;
  quantity: Decimal;
  openingQuantity?: Decimal;
  calculationStartDate?: Date | null;
  unitPriceBrl: Decimal | null;
  exchangeRateBrl: Decimal | null;
  totalBrl: Decimal;
  strategy: string | null;
};

export type NewTransaction = {
  positionId: string;
  kind: StoredTransactionKind;
  occurredOn: Date;
  quantity: Decimal;
  unitPriceBrl: Decimal | null;
  amountBrl: Decimal;
  note?: string | null;
} & Partial<UsdValues>;

export interface EditablePositionsRepository {
  identities(monthId: string): Promise<{ accountId: string; assetId: string }[]>;
  findInMonth(positionId: string, monthId: string): Promise<PositionForEdit | null>;
  create(position: NewPosition): Promise<string>;
  setStrategy(positionId: string, strategy: string | null): Promise<void>;
  setAllocations(positionId: string, allocations: readonly AllocationRow[]): Promise<void>;
  /** Apaga a posição do mês; devolve quantas apagou. */
  deleteInMonth(positionId: string, monthId: string): Promise<number>;
  setCalculationStart(positionId: string, start: Date | null): Promise<void>;
  /** Posições do mês com o símbolo de cotação. */
  withQuoteSymbol(monthId: string, symbol: string): Promise<{ id: string; quantity: Decimal }[]>;
  reprice(positionId: string, unitPriceBrl: Decimal, totalBrl: Decimal): Promise<void>;
  /** Câmbio das posições em dólar do mês. */
  setExchangeRate(monthId: string, rate: Decimal): Promise<void>;
  /** Posições com quantidade da competência, para a clonagem. */
  clonable(monthId: string): Promise<ClonablePosition[]>;
  createTransaction(transaction: NewTransaction): Promise<void>;
  countTransactionsWithNotePrefix(positionId: string, prefix: string): Promise<number>;
  /** Rendimentos registrados que não vieram do cálculo automático. */
  countManualIncome(positionId: string, autoIncomeNote: string): Promise<number>;
  deleteAutoIncome(positionId: string, autoIncomeNote: string): Promise<void>;
  incomeState(positionId: string): Promise<{ calculatedIncomeBrl: Decimal; incomeCalculatedThrough: Date | null }>;
  clearIncomeCalculation(positionId: string): Promise<void>;
}

export type AssetRecord = { id: string; quoteSymbol: string | null };

export type NewAsset = {
  normalizedKey: string;
  name: string;
  ticker: string | null;
  quoteSymbol: string | null;
  baseCurrency: string;
  maturityDate: Date | null;
  liquidity: string | null;
  quoteProviderId: string | null;
  cashAccount: boolean;
  assetType: string;
  autoIncome?: boolean;
  appliedOn?: Date;
};

export type AssetIncomeInfo = {
  autoIncome: boolean;
  quoteSymbol: string | null;
  assetType: string | null;
  baseCurrency: string;
  name: string;
  cashAccount: boolean;
};

export interface CatalogRepository {
  findAccount(id: string): Promise<{ id: string; institutionName: string } | null>;
  findInstitution(id: string): Promise<{ id: string; name: string } | null>;
  findInstitutionByKey(normalizedName: string): Promise<{ name: string } | null>;
  createInstitution(name: string, normalizedName: string): Promise<{ id: string; name: string }>;
  accountNames(institutionId: string): Promise<string[]>;
  createAccount(institutionId: string, name: string): Promise<string>;
  findAsset(id: string): Promise<AssetRecord | null>;
  findAssetByKey(normalizedKey: string): Promise<{ name: string } | null>;
  /** Moeda da CoinGecko já guardada para o símbolo no ativo mais antigo. */
  providerIdOf(symbol: string): Promise<string | null>;
  createAsset(asset: NewAsset): Promise<string>;
  incomeInfo(assetId: string): Promise<AssetIncomeInfo>;
  appliedOn(assetId: string): Promise<Date | null>;
  currencyOf(assetId: string): Promise<{ baseCurrency: string; quoteSymbol: string | null } | null>;
  /** O ativo com o que a edição dos atributos confere. */
  assetForAttributes(assetId: string): Promise<AssetCurrent | null>;
  /** Id do ativo que usa a chave, ou nulo. */
  keyOwner(normalizedKey: string): Promise<string | null>;
  /** Grava nome, chave, liquidez, vencimento, conta corrente, rendimento automático e tipo. */
  updateAttributes(assetId: string, data: Omit<AssetState, "id">): Promise<void>;
}

export type QuoteType = { instrumentType: string; baseCurrency: string };

export interface MonthQuotesRepository {
  monthValues(referenceDate: Date, symbols?: string[]): Promise<Map<string, MonthQuoteValue>>;
  /** Tipo e moeda já conhecidos do símbolo: a cotação compartilhada mais recente, senão o histórico diário. */
  storedType(symbol: string): Promise<QuoteType | null>;
  /** Tipo e moeda para uma cotação digitada: a compartilhada mais recente, senão uma digitada antes. */
  referenceType(symbol: string): Promise<QuoteType | null>;
  /** Símbolos cuja última busca no mês falhou (spec 028). */
  lastFailed(symbols: readonly string[], referenceDate: Date): Promise<Set<string>>;
  createShared(quote: QuoteType & { referenceDate: Date; symbol: string; valueBrl: Decimal; quoteDate: Date | null }): Promise<void>;
  /** Grava ou troca a digitada do usuário no mês. */
  saveManual(quote: QuoteType & { referenceDate: Date; symbol: string; valueBrl: Decimal }): Promise<void>;
  registerSymbol(symbol: string, type: QuoteType, providerId: string | null): Promise<void>;
  /** Cria a cotação do dia se faltar; devolve o id criado, ou nulo se já havia. */
  createDailyIfMissing(quote: QuoteType & { symbol: string; quoteDate: Date; valueBrl: Decimal; provider: string; fetchedAt: Date }): Promise<string | null>;
  /** Repete as cotações de um mês no seguinte, marcadas como repetidas (spec 021). */
  carry(source: Date, target: Date): Promise<void>;
}

export type IncomeValuationResult = { positionId: string; state: "calculated" | "unavailable"; message?: string };

export interface IncomeValuation {
  /** Rendimento automático das posições do mês, ou de uma, até `asOf` (spec 079). */
  value(where: { monthId: string } | { positionId: string }, asOf?: string): Promise<IncomeValuationResult[]>;
}

export type MovementPosition = {
  id: string;
  accountId: string;
  assetId: string;
  quantity: Decimal;
  unitPriceBrl: Decimal | null;
  totalBrl: Decimal;
  calculationStartDate: Date | null;
  asset: { quoteSymbol: string | null; baseCurrency: string; name: string; autoIncome: boolean };
};

export type StoredMovement = {
  id: string;
  kind: StoredTransactionKind;
  positionId: string;
  transferId: string | null;
  occurredOn: Date;
  quantity: Decimal;
  amountBrl: Decimal;
} & UsdValues;

export type MovementValues = {
  kind: StoredTransactionKind;
  occurredOn: Date;
  quantity: Decimal;
  unitPriceBrl: Decimal | null;
  amountBrl: Decimal;
  note: string | null;
} & UsdValues;

/** Movimentações das posições (specs 056 e 057). */
export interface MovementsRepository {
  findPosition(monthId: string, positionId: string): Promise<MovementPosition | null>;
  findInMonth(monthId: string, transactionId: string): Promise<StoredMovement | null>;
  update(transactionId: string, values: MovementValues): Promise<void>;
  /** As pernas de uma transferência (liquidação antiga) no mês. */
  legs(transferId: string, monthId: string): Promise<{ id: string; positionId: string }[]>;
  deleteMany(transactionIds: readonly string[]): Promise<void>;
  /** A mesma conta e ativo aparecem numa competência depois desta. */
  existsLater(accountId: string, assetId: string, referenceDate: Date): Promise<boolean>;
  quantityInputs(positionId: string): Promise<{
    openingQuantity: Decimal;
    calculatedIncomeBrl: Decimal;
    quoted: boolean;
    transactions: { kind: StoredTransactionKind; quantity: Decimal; amountBrl: Decimal }[];
  }>;
  pricing(positionId: string): Promise<{
    unitPriceBrl: Decimal | null;
    calculationStartDate: Date | null;
    asset: { quoteSymbol: string | null; autoIncome: boolean };
  }>;
  setQuantity(positionId: string, quantity: Decimal, totalBrl: Decimal): Promise<void>;
  totalOf(positionId: string): Promise<Decimal>;
}

export interface UsdValuation {
  resolve(input: {
    amountUsd?: string | null;
    exchangeRateBrl?: string | null;
    occurredOn: string;
    quantity: Decimal;
    amountBrl: Decimal | null;
  }): Promise<{ values: UsdValues; amountBrl: Decimal | null }>;
}

export interface VerifiedTickers {
  /** O ticker conferido nesta competência pelo usuário da operação, ou nulo se o token venceu. */
  read(token: string, monthId: string): VerifiedTicker | null;
}

export type MonthEditRepositories = {
  months: EditableMonthsRepository;
  /** O mês como agregado (posições e evento de fechamento), o mesmo repositório da virada (spec 142, F7). */
  portfolioMonths: PortfolioMonthsRepository;
  undo: MonthUndoRepository;
  positions: EditablePositionsRepository;
  catalog: CatalogRepository;
  quotes: MonthQuotesRepository;
  income: IncomeValuation;
  usd: UsdValuation;
  movements: MovementsRepository;
};
