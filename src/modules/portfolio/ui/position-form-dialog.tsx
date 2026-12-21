"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Tabs } from "@base-ui/react/tabs";
import {
  ArrowClockwiseIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  LockSimpleIcon,
  PlusIcon,
  TrashIcon,
  WarningCircleIcon,
  XCircleIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { useEffect, useState, useTransition, type ReactNode } from "react";

import { addPositionAction, editPositionAction, type EditActionResult } from "@/app/actions/edit-month";
import { DatePicker } from "@/components/ui/date-picker";
import { adornmentClass, field } from "@/components/ui/field";
import { Picker, type PickerOption } from "@/components/ui/picker";
import { cn } from "@/lib/utils";
import type { EditingCatalog } from "@/modules/portfolio/application/get-editing-catalog";
import type { MonthPosition, MonthQuote } from "@/modules/portfolio/application/get-month-positions";
import {
  ASSET_KIND_DEFINITIONS,
  ASSET_KINDS,
  baseCurrencyOf,
  buildAssetKey,
  cleanName,
  defaultAllocation,
  normalizeKey,
  normalizeTicker,
  tickerHint,
  USD_SYMBOL,
  type AssetKind,
} from "@/modules/portfolio/domain/asset-kinds";
import {
  ASSET_CLASSES,
  ASSET_TYPE_LABELS,
  ASSET_TYPES,
  classificationIssue,
  fitClassification,
  redemptionsOf,
  subclassesOf,
  type AssetType,
} from "@/modules/portfolio/domain/classification";
import { normalizeLiquidity } from "@/modules/portfolio/domain/liquidity";
import { indexerOfSubclass, supportsAutoIncome, type AutoIncomeIndexer } from "@/modules/portfolio/domain/fixed-income-policy";
import { FlowHeading, FlowSteps } from "@/modules/portfolio/ui/flow-steps";
import { categoryColor } from "@/modules/portfolio/presentation/category-colors";
import { prefetchTreasuryCatalog, TreasuryPicker } from "@/modules/portfolio/ui/treasury-picker";
import { formatBrl, formatPriceBrl, parseLocaleNumber } from "@/modules/portfolio/presentation/portfolio-format";
import {
  AllocationPicker,
  backdropClass,
  Field,
  inputClass,
  LiquidityPicker,
  primaryButtonClass,
  RedemptionPicker,
  secondaryButtonClass,
} from "@/modules/portfolio/ui/edit-dialogs";
import { providerLabel } from "@/modules/quotes/domain/quote-refresh";
import {
  tickerCheckAllowsSaving,
  type CoinCandidate,
  type TickerCheckResponse,
} from "@/modules/quotes/domain/ticker-check";

// Formulário único da posição (specs 043 e 066): inclusão guiada por etapas
// obrigatórias e edição com três abas. Geral identifica a posição; Ativo,
// o que depende do tipo; Rateio, a divisão entre classificações. Na edição,
// tipo, instituição e ticker são só leitura, e nome, vencimento e liquidez,
// que são do ativo, valem para todos os meses. Na inclusão, os dados da etapa
// atual precisam estar completos antes de avançar à conferência e salvar.
// Salvar grava na hora, com desfazer; só um mês aberto aceita edição (spec 034).

export type PositionFormMonth = { id: string; label: string; isCurrent: boolean; quotes: MonthQuote[]; referenceDate: Date };
export type PositionFormTarget = { mode: "add" } | { mode: "edit"; position: MonthPosition };

type TabKey = "geral" | "ativo" | "rateio" | "revisar";
/** Classificação do rateio; `rate` é a rentabilidade dela (spec 079), % do CDI ou % ao ano. */
type AllocationRow = { key: number; assetClass: string; subclass: string; duration: string; weight: string; rate: string };

function rateText(rate: number | null | undefined) {
  return rate === null || rate === undefined ? "" : String(rate).replace(".", ",");
}
type Issue = { tab: TabKey; message: string };

const TABS: { key: TabKey; label: string }[] = [
  { key: "geral", label: "Geral" },
  { key: "ativo", label: "Ativo" },
  { key: "rateio", label: "Rateio" },
];
const NEW_INSTITUTION = "nova:";
const DEFAULT_ACCOUNT_NAME = "Principal";
const CHECK_DEBOUNCE_MS = 500;

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(600px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

export function PositionFormDialog({
  open,
  onOpenChange,
  target,
  formKey,
  catalog,
  month,
  occupied,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Continua definido depois de fechar, para o conteúdo não sumir na animação. */
  target: PositionFormTarget | null;
  /** Muda a cada abertura e recomeça o formulário. */
  formKey: number;
  catalog: EditingCatalog;
  month: PositionFormMonth;
  /** Conta e ativo (`conta:ativo`) que já têm posição na competência. */
  occupied: Set<string>;
  onSaved: (result: EditActionResult) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="position-form">
          {target ? (
            <PositionForm
              key={formKey}
              target={target}
              catalog={catalog}
              month={month}
              occupied={occupied}
              onSaved={(result) => {
                onSaved(result);
                onOpenChange(false);
              }}
            />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PositionForm({
  target,
  catalog,
  month,
  occupied,
  onSaved,
}: {
  target: PositionFormTarget;
  catalog: EditingCatalog;
  month: PositionFormMonth;
  occupied: Set<string>;
  onSaved: (result: EditActionResult) => void;
}) {
  const editing = target.mode === "edit" ? target.position : null;
  const [tab, setTab] = useState<TabKey>("geral");
  const [showIssues, setShowIssues] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();

  // Geral.
  const [kind, setKind] = useState<AssetKind | null>(null);
  const [institutionValue, setInstitutionValue] = useState<string | null>(null);
  const [createdInstitution, setCreatedInstitution] = useState<{ key: string; name: string } | null>(null);
  const [assetName, setAssetName] = useState(editing?.assetName ?? "");
  const [value, setValue] = useState(editing ? editableValue(editing) : "");
  // A inclusão cadastra o saldo atual, sem exigir uma escolha contábil (spec 066).
  const initialKind = "OPENING" as const;
  const [strategy, setStrategy] = useState(editing?.strategy ?? "");
  // Ativo.
  const [tickerText, setTickerText] = useState("");
  const [coinChoice, setCoinChoice] = useState<{ symbol: string; id: string } | null>(null);
  const [coinCandidates, setCoinCandidates] = useState<{ symbol: string; coins: CoinCandidate[] } | null>(null);
  const [manualPrice, setManualPrice] = useState("");
  // Custo em US$ do saldo inicial de um ativo em dólar (spec 113); vazio, o app estima pelo dólar do dia.
  const [costUsd, setCostUsd] = useState("");
  // Tesouro (spec 070): a posição pode ser informada pelo valor em reais, como o
  // saldo que o banco mostra; a quantidade de títulos sai pelo preço.
  const [valueKind, setValueKind] = useState<"quantity" | "amount">("quantity");
  const [maturity, setMaturity] = useState(editing?.maturityDate ?? "");
  const [liquidity, setLiquidity] = useState(editing?.liquidity ?? "");
  // Tipo do ativo (spec 068): na edição, escolhido numa lista fixa; na
  // inclusão, é o próprio tipo escolhido na primeira etapa.
  const [assetType, setAssetType] = useState<AssetType | null>(editing?.assetType ?? null);
  // Rateio: na inclusão, segue o tipo e o ativo escolhidos até ser mexido.
  const [rows, setRows] = useState<AllocationRow[] | null>(() =>
    editing
      ? editing.allocations.map((allocation, index) => ({
          key: index,
          assetClass: allocation.assetClass,
          subclass: allocation.subclass,
          duration: allocation.duration,
          weight: formatWeight(allocation.weight),
          rate: rateText(allocation.ratePercent),
        }))
      : null,
  );
  const [nextRowKey, setNextRowKey] = useState(100);
  // Rendimento automático (spec 079): na renda fixa e no caixa em reais. A
  // rentabilidade é de cada classificação Pós-fixado (% do CDI) ou Prefixado
  // (% ao ano); a flag é da posição.
  const [autoIncome, setAutoIncome] = useState(editing?.autoIncome ?? false);
  const [appliedOn, setAppliedOn] = useState(() => defaultAppliedOn(month.referenceDate));

  const quoteOf = (symbol: string) => month.quotes.find((entry) => entry.symbol === symbol)?.valueBrl ?? null;

  // Instituição: existente ou nova, criada ao salvar com a conta "Principal"
  // (spec 040); a conta não aparece na interface.
  const institutionOptions: PickerOption[] = [
    ...catalog.institutions.map((institution) => ({ value: institution.id, label: institution.name })),
    ...(createdInstitution
      ? [{ value: `${NEW_INSTITUTION}${createdInstitution.key}`, label: createdInstitution.name, hint: "nova" }]
      : []),
  ];
  const institutionName = editing
    ? editing.institutionName
    : institutionValue?.startsWith(NEW_INSTITUTION)
      ? (createdInstitution?.name ?? null)
      : (catalog.institutions.find((entry) => entry.id === institutionValue)?.name ?? null);
  const account = resolveAccount(institutionValue, createdInstitution, catalog);

  const createInstitution = (text: string) => {
    const name = cleanName(text);
    const key = normalizeKey(name);

    if (!key) {
      return;
    }

    // Um nome igual sem acentos, maiúsculas ou pontuação é a mesma instituição.
    const existing = catalog.institutions.find((institution) => normalizeKey(institution.name) === key);

    if (existing) {
      setInstitutionValue(existing.id);
      return;
    }

    setCreatedInstitution({ key, name });
    setInstitutionValue(`${NEW_INSTITUTION}${key}`);
  };

  const chooseKind = (next: string) => {
    setKind(next as AssetKind);
    setManualPrice("");
    setValueKind("quantity");

    if (next === "treasury") {
      // A lista de títulos já começa a carregar enquanto o usuário escolhe a instituição.
      void prefetchTreasuryCatalog().catch(() => undefined);
    }

    if (!ASSET_KIND_DEFINITIONS[next as AssetKind].allowsMaturity) {
      setMaturity("");
    }
  };

  // Ativo da inclusão: a identidade é a mesma que o servidor calcula, e um
  // ativo existente com a mesma chave é reaproveitado (spec 040).
  const definition = kind ? ASSET_KIND_DEFINITIONS[kind] : null;
  const typedName = cleanName(assetName);
  const symbol =
    definition?.ticker === "usd"
      ? USD_SYMBOL
      : definition?.ticker === "market" && kind
        ? normalizeTicker(kind, tickerText)
        : null;
  const chosenCoinId = kind === "crypto" && symbol && coinChoice?.symbol === symbol ? coinChoice.id : null;
  const check = useTickerCheck(
    month.id,
    !editing && definition?.ticker === "market" ? kind : null,
    symbol,
    chosenCoinId,
  );
  const checkedCoins = check.state === "done" && check.response.status === "found" ? check.response.coins : undefined;

  if (symbol && checkedCoins && coinCandidates?.symbol !== symbol) {
    setCoinCandidates({ symbol, coins: checkedCoins });
  }

  const coins = kind === "crypto" && symbol && coinCandidates?.symbol === symbol ? coinCandidates.coins : null;
  const checkedCoinId =
    check.state === "done" && check.response.status === "found" ? (check.response.coinId ?? null) : null;
  const treasuryMaturity = (editing?.quoteSymbol ?? (kind === "treasury" ? symbol : null))?.startsWith("TD:")
    ? (editing?.quoteSymbol ?? symbol)!.slice(-10) : null;
  const maturityDate = treasuryMaturity ?? ((editing ? allowsMaturityOf(editing) : definition?.allowsMaturity) && maturity ? maturity : null);
  const assetKey =
    !editing && definition && normalizeKey(typedName) && (definition.ticker === null ? institutionName : symbol)
      ? buildAssetKey({ name: typedName, ticker: symbol, institutionName: institutionName ?? "", maturityDate })
      : null;
  const catalogAsset = assetKey ? catalog.assets.find((asset) => asset.normalizedKey === assetKey) : undefined;
  const isNewAsset = !editing && assetKey !== null && !catalogAsset;
  const response = check.state === "done" ? check.response : null;
  const needsManualPrice =
    isNewAsset &&
    definition?.ticker === "market" &&
    (response?.status === "unavailable" || (response?.status === "found" && !month.isCurrent));
  const manualPriceValue = parseLocaleNumber(manualPrice);
  const treasury = !editing && kind === "treasury";
  // No Tesouro novo, o preço oficial vem sugerido e pode ser trocado pelo seu.
  const officialTreasuryPrice =
    treasury && isNewAsset && response?.status === "found" && month.isCurrent ? response.priceBrl : null;
  const showPriceField = needsManualPrice || officialTreasuryPrice !== null;
  const ownTreasuryPrice = officialTreasuryPrice !== null && manualPriceValue !== null && manualPriceValue > 0;

  // Cotação para a prévia do total e para saber se o ativo pode ser salvo.
  let price: number | null = null;
  let missingQuoteSymbol: string | null = null;
  let tickerIssue: string | null = null;

  if (editing) {
    price = editing.unitPriceBrl;
  } else if (catalogAsset) {
    price = catalogAsset.quoteSymbol ? quoteOf(catalogAsset.quoteSymbol) : null;
    missingQuoteSymbol = catalogAsset.quoteSymbol && !price ? catalogAsset.quoteSymbol : null;
  } else if (definition?.ticker === "usd") {
    price = quoteOf(USD_SYMBOL);
    missingQuoteSymbol = price ? null : USD_SYMBOL;
  } else if (definition?.ticker === "market") {
    if (!symbol) {
      tickerIssue = "Informe um ticker válido.";
    } else if (!tickerCheckAllowsSaving(response)) {
      tickerIssue = check.state === "checking" || check.state === "idle" ? "Aguarde a conferência do ticker." : "Confira o ticker.";
    } else if (response.status === "known" || (response.status === "found" && month.isCurrent)) {
      price = ownTreasuryPrice ? manualPriceValue : response.priceBrl;
    } else if (needsManualPrice) {
      price = manualPriceValue !== null && manualPriceValue > 0 ? manualPriceValue : null;
    }
  }

  const quoted = editing ? Boolean(editing.quoteSymbol) : catalogAsset ? Boolean(catalogAsset.quoteSymbol) : Boolean(definition?.ticker);
  const quoteSymbol = editing ? editing.quoteSymbol : (catalogAsset?.quoteSymbol ?? symbol);
  const amountMode = treasury && valueKind === "amount";
  const usdCostApplies =
    !editing &&
    quoted &&
    quoteSymbol !== USD_SYMBOL &&
    (catalogAsset ? catalogAsset.baseCurrency : kind ? baseCurrencyOf(kind, symbol) : null) === "USD";
  const valueLabel =
    !editing && !kind
      ? "Quantidade ou saldo"
      : amountMode
        ? "Valor da posição (R$)"
        : treasury
          ? "Quantidade de títulos"
          : quoteSymbol === USD_SYMBOL
            ? "Saldo (US$)"
            : quoted
              ? "Quantidade"
              : "Saldo (R$)";
  const parsedValue = parseLocaleNumber(value);
  // Valor da posição em reais e, no Tesouro pelo valor, os títulos que ele compra.
  const positionTotal =
    parsedValue === null ? null : amountMode ? parsedValue : quoted ? (price === null ? null : parsedValue * price) : parsedValue;
  const impliedQuantity = amountMode && parsedValue !== null && price ? parsedValue / price : null;
  const duplicate = Boolean(
    account?.accountId && catalogAsset && occupied.has(`${account.accountId}:${catalogAsset.id}`),
  );

  // Rateio da inclusão: o do ativo existente ou o padrão do tipo.
  const derivedRows: AllocationRow[] =
    catalogAsset && catalogAsset.allocations.length > 0
      ? catalogAsset.allocations.map((allocation, index) => ({
          key: index,
          assetClass: allocation.assetClass,
          subclass: allocation.subclass,
          duration: allocation.duration,
          weight: formatWeight(allocation.weight),
          rate: rateText(allocation.ratePercent),
        }))
      : kind
        ? [{ key: 0, ...defaultAllocation(kind, symbol), weight: "100", rate: "" }]
        : [{ key: 0, assetClass: "", subclass: "", duration: "", weight: "100", rate: "" }];
  const allocationRows = rows ?? derivedRows;
  const weightSum = allocationRows.reduce((total, row) => total + (parseLocaleNumber(row.weight) ?? 0), 0);
  // A classificação vem da lista fixa (spec 068); uma antiga, fora dela, só
  // continua se a posição editada já a tinha.
  const knownRow = (row: AllocationRow) =>
    classificationIssue(row) === null ||
    Boolean(
      editing?.allocations.some(
        (entry) => entry.assetClass === row.assetClass && entry.subclass === row.subclass && entry.duration === row.duration,
      ),
    );
  const rowsComplete = allocationRows.every(
    (row) =>
      row.assetClass.trim() &&
      row.subclass.trim() &&
      row.duration.trim() &&
      knownRow(row) &&
      (parseLocaleNumber(row.weight) ?? 0) > 0,
  );
  const balanced = Math.abs(weightSum - 100) <= 0.01;

  const changeRows = (change: (current: AllocationRow[]) => AllocationRow[]) => setRows(change(allocationRows));
  // Classe, subclasse e resgate dependem uns dos outros: trocar a classe limpa
  // o que não vale nela e já escolhe a única opção, quando há só uma.
  const updateRow = (key: number, field: keyof Omit<AllocationRow, "key">, text: string) =>
    changeRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const changed = { ...row, [field]: text };
        const next = field === "assetClass" ? { ...changed, ...fitClassification(changed) } : changed;
        // Outro indexador, outra taxa: o % do CDI não vale como % ao ano.
        return indexerOfSubclass(next.subclass) === indexerOfSubclass(row.subclass) ? next : { ...next, rate: "" };
      }),
    );

  // Rentabilidade por classificação (spec 079): cada classificação Pós-fixado
  // ou Prefixado de uma renda fixa ou caixa em reais tem a sua.
  const incomeType = editing ? (editing.quoteSymbol ? null : editing.assetType) : isNewAsset ? kind : null;
  const rowIndexer = (row: AllocationRow): AutoIncomeIndexer | null =>
    supportsAutoIncome(incomeType) ? indexerOfSubclass(row.subclass) : null;
  const incomeAvailable = allocationRows.some((row) => rowIndexer(row) !== null);
  const wantsAutoIncome = incomeAvailable && autoIncome;
  const rowRate = (row: AllocationRow) => (rowIndexer(row) && row.rate.trim() ? row.rate.trim() : null);

  const issues: Issue[] = [];

  if (!editing) {
    if (!kind) {
      issues.push({ tab: "geral", message: "Escolha o tipo do ativo." });
    }
    if (!institutionName) {
      issues.push({ tab: "geral", message: "Escolha a instituição." });
    }
  }
  if (!typedName) {
    issues.push({ tab: editing ? "geral" : "ativo", message: "Informe o nome do ativo." });
  }
  if (!editing && (parsedValue === null || parsedValue < 0)) {
    issues.push({
      tab: "ativo",
      message: !editing && !kind ? "Informe a quantidade ou o saldo." : quoted && quoteSymbol !== USD_SYMBOL ? "Informe a quantidade." : "Informe o saldo.",
    });
  }
  if (duplicate) {
    issues.push({ tab: "ativo", message: "Este ativo já tem posição nesta instituição." });
  }
  if (!editing && kind) {
    if (tickerIssue && !catalogAsset) {
      issues.push({ tab: "ativo", message: tickerIssue });
    }
    if (needsManualPrice && (manualPriceValue === null || manualPriceValue <= 0)) {
      issues.push({ tab: "ativo", message: treasury ? "Informe o preço do título em R$." : "Informe a cotação em R$." });
    }
    if (officialTreasuryPrice !== null && manualPrice.trim() !== "" && !ownTreasuryPrice) {
      issues.push({ tab: "ativo", message: "Informe um preço do título válido ou deixe em branco para usar o oficial." });
    }
    if (missingQuoteSymbol) {
      issues.push({
        tab: "ativo",
        message: `Não há cotação de ${missingQuoteSymbol} nesta competência. Informe-a na página de cotações antes.`,
      });
    }
  }
  if (!rowsComplete) {
    issues.push({ tab: "rateio", message: "Escolha classe, subclasse e resgate da lista e informe o peso de cada classificação." });
  } else if (!balanced) {
    issues.push({ tab: "rateio", message: `O rateio soma ${formatWeight(weightSum)}%; precisa somar 100%.` });
  }

  const badRate = allocationRows.findIndex((row) => {
    const rate = rowRate(row);
    return rate !== null && !((parseLocaleNumber(rate) ?? 0) > 0);
  });

  if (badRate >= 0) {
    issues.push({ tab: "rateio", message: `Revise a rentabilidade da classificação ${badRate + 1}.` });
  } else if (wantsAutoIncome && allocationRows.some((row) => !rowIndexer(row))) {
    issues.push({
      tab: "rateio",
      message: "Com o rendimento automático, cada classificação precisa ser pós-fixada ou prefixada.",
    });
  } else if (wantsAutoIncome && allocationRows.some((row) => !rowRate(row))) {
    issues.push({ tab: "rateio", message: "Informe a rentabilidade para calcular o rendimento automaticamente." });
  }
  if (wantsAutoIncome && !editing && !appliedOn) {
    issues.push({ tab: "rateio", message: "Informe o dia da aplicação." });
  }

  const tabsWithIssues = new Set(issues.map((issue) => issue.tab));
  const flowKeys: TabKey[] = ["geral", "ativo", "rateio", "revisar"];
  const flowStep = flowKeys.indexOf(tab);
  const nextStep = () => {
    const blocking = issues.find((issue) => issue.tab === tab) ?? (tab === "rateio" ? issues[0] : null);
    if (blocking) { setShowIssues(true); setTab(blocking.tab); return; }
    setShowIssues(false); setTab(flowKeys[flowStep + 1]);
  };

  const visibleIssue = showIssues ? (issues.find((issue) => issue.tab === tab) ?? issues[0] ?? null) : null;

  const submit = () => {
    setError(null);

    if (issues.length > 0) {
      setShowIssues(true);
      if (!tabsWithIssues.has(tab)) {
        setTab(issues[0].tab);
      }
      return;
    }

    const income = supportsAutoIncome(incomeType) ? { autoIncome: wantsAutoIncome } : {};
    const allocations = allocationRows.map((row) => ({
      assetClass: row.assetClass.trim(),
      subclass: row.subclass.trim(),
      duration: row.duration.trim(),
      weightPercent: row.weight.trim().replace(",", "."),
      ratePercent: rowRate(row),
    }));

    startSaving(async () => {
      let result: EditActionResult;

      if (editing) {
        result = await editPositionAction({
          monthId: month.id,
          edit: {
            positionId: editing.id,
            strategy: strategy || null,
            allocations,
            asset: {
              name: typedName,
              liquidity: normalizeLiquidity(liquidity),
              maturityDate,
              ...(assetType ? { assetType } : {}),
              ...income,
            },
          },
        });
      } else if (kind && account) {
        result = await addPositionAction({
          monthId: month.id,
          addition: {
            ...(account.accountId ? { accountId: account.accountId } : { newAccount: account.newAccount }),
            ...(catalogAsset
              ? { assetId: catalogAsset.id }
              : {
                  newAsset: {
                    name: typedName,
                    kind,
                    ticker: symbol,
                    maturityDate,
                    liquidity: normalizeLiquidity(liquidity),
                    quoteCheckToken:
                      response?.status === "found" || response?.status === "unavailable" ? response.token : null,
                    manualPriceBrl: needsManualPrice || ownTreasuryPrice ? manualPrice.trim() : null,
                    ...income,
                    ...(wantsAutoIncome ? { appliedOn } : {}),
                  },
                }),
            value: value.trim(),
            ...(amountMode ? { valueKind: "amount" as const } : {}),
            ...(usdCostApplies && costUsd.trim() ? { initialAmountUsd: costUsd.trim() } : {}),
            initialKind,
            strategy: strategy || null,
            allocations,
          },
        });
      } else {
        return;
      }

      if (result.ok) {
        onSaved(result);
      } else {
        if (!editing && /conferência do ticker .* expirou/i.test(result.message)) {
          check.refresh();
          setTab("ativo");
          setError("A conferência venceu. Estamos atualizando a cotação; confira os dados e continue. Seu preenchimento foi preservado.");
        } else setError(result.message);
      }
    });
  };

  const strategyOptions: PickerOption[] = [
    { value: "", label: "Sem estratégia" },
    ...catalog.strategies.map((entry) => ({ value: entry, label: entry })),
  ];
  const market = !editing && definition?.ticker === "market";
  const baseCurrency = editing?.baseCurrency ?? catalogAsset?.baseCurrency ?? (kind ? baseCurrencyOf(kind, symbol) : null);
  const canEditMaturity = !treasuryMaturity && kind !== "treasury" && (editing ? allowsMaturityOf(editing) : Boolean(definition?.allowsMaturity));


  return (
    <>
      <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
        <div className="min-w-0">
          <Dialog.Title className="truncate text-base font-semibold tracking-[-0.02em]">
            {editing ? `Editar ${editing.assetName}` : "Adicionar posição"}
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">
            {editing
              ? `${editing.institutionName} · ${month.label}`
              : `${month.label} · preencha cada etapa e confira antes de salvar.`}
          </Dialog.Description>
        </div>
        <Dialog.Close
          aria-label="Fechar"
          className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <XIcon aria-hidden="true" size={14} weight="bold" />
        </Dialog.Close>
      </header>

      <Tabs.Root value={tab} onValueChange={(next) => setTab(next as TabKey)} className="flex min-h-0 flex-1 flex-col">
        {editing ? <Tabs.List
          aria-label="Seções da posição"
          className="relative mx-5 mt-4 grid shrink-0 grid-cols-3 rounded-xl border border-border bg-background/40 p-1 sm:mx-6"
        >
          <Tabs.Indicator className="absolute top-1 bottom-1 left-[var(--active-tab-left)] w-[var(--active-tab-width)] rounded-lg bg-white/[0.07] transition-[left,width] duration-200 ease-out" />
          {TABS.map((entry) => {
            const locked = entry.key !== "geral" && !editing && kind === null;

            return (
              <Tabs.Tab
                key={entry.key}
                value={entry.key}
                disabled={locked}
                title={locked ? "Escolha o tipo do ativo na aba Geral para liberar." : undefined}
                data-locked={locked ? "" : undefined}
                className="relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-active:text-foreground data-disabled:cursor-not-allowed data-disabled:text-muted-foreground/50 data-disabled:hover:text-muted-foreground/50"
              >
                {locked ? (
                  <LockSimpleIcon aria-hidden="true" size={12} weight="bold" className="shrink-0" />
                ) : null}
                {entry.label}
                {entry.key === "rateio" && !locked ? (
                  <span
                    className={cn(
                      "font-mono text-[length:var(--fs-10)]",
                      balanced && rowsComplete ? "text-muted-foreground" : "text-warning-foreground",
                    )}
                  >
                    {formatWeight(weightSum)}%
                  </span>
                ) : null}
                {showIssues && !locked && tabsWithIssues.has(entry.key) ? (
                  <span aria-label="com pendências" className="size-1.5 rounded-full bg-warning-foreground" />
                ) : null}
              </Tabs.Tab>
            );
          })}
        </Tabs.List> : <FlowSteps steps={["Posição", "Ativo", "Rateio", "Conferir"]} current={flowStep} />}

        {!editing && catalogAsset ? (
          <div className="mx-5 mt-3 sm:mx-6" data-asset-existing="">
            <StatusLine tone="success">
              {`${catalogAsset.name} já existe: a posição usa este ativo e o rateio da posição mais recente dele.`}
            </StatusLine>
          </div>
        ) : null}

        {/* Altura mínima: trocar de aba não faz o diálogo pular de tamanho. */}
        <div className="min-h-[min(19rem,40dvh)] flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          <Tabs.Panel value="geral" className="space-y-4 outline-none">
            {!editing ? <FlowHeading title="Identifique sua posição" description="Escolha onde ela está e como você quer identificá-la." /> : null}
            {editing ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Tipo do ativo">
                  <Picker
                    aria-label="Tipo do ativo"
                    options={ASSET_TYPES.map((entry) => ({ value: entry, label: ASSET_TYPE_LABELS[entry] }))}
                    value={assetType}
                    onValueChange={(next) => setAssetType(next as AssetType)}
                  />
                </Field>
                <ReadOnly label="Instituição" value={editing.institutionName} />
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tipo do ativo">
                  <Picker
                    aria-label="Tipo do ativo"
                    options={ASSET_KINDS.map((entry) => ({
                      value: entry,
                      label: ASSET_KIND_DEFINITIONS[entry].label,
                      hint: ASSET_KIND_DEFINITIONS[entry].hint,
                    }))}
                    value={kind}
                    onValueChange={chooseKind}
                    placeholder="Escolha o tipo"
                  />
                </Field>
                <Field label="Instituição">
                  <Picker
                    aria-label="Instituição"
                    options={institutionOptions}
                    value={institutionValue}
                    onValueChange={setInstitutionValue}
                    onCreate={createInstitution}
                    placeholder="Selecione ou digite"
                    emptyMessage="Digite para criar uma instituição"
                  />
                </Field>
              </div>
            )}

            {editing ? <>
            <Field label="Nome do ativo">
              <input
                aria-label="Nome do ativo"
                value={assetName}
                onChange={(event) => setAssetName(event.target.value)}
                autoComplete="off"
                placeholder={market ? "Como ETF - VOO" : "Como CDB Banco X 110%"}
                className={inputClass}
              />
            </Field>
            {editing ? (
              <p className="-mt-1.5 text-[length:var(--fs-11)] text-muted-foreground">Tipo e nome são do ativo e valem para todos os meses.</p>
            ) : null}

            </> : null}
            <div className="grid gap-3 sm:grid-cols-2">
              {editing ? <ReadOnly label={valueLabel} value={value} mono /> : null}
              <Field label="Estratégia">
                <Picker aria-label="Estratégia" options={strategyOptions} value={strategy} onValueChange={setStrategy} />
              </Field>
            </div>
            {editing ? <p className="-mt-1.5 text-[length:var(--fs-11)] text-muted-foreground" data-testid="position-form-value-hint">Para mudar a quantidade ou o saldo, use Movimentar.</p> : null}

          </Tabs.Panel>

          <Tabs.Panel value="ativo" className="space-y-4 outline-none">
            {!editing ? <FlowHeading title="Informe o ativo e o saldo atual" description="A cotação é conferida automaticamente. Depois, informe a quantidade ou o saldo desta posição." /> : null}
            {!editing && !kind ? (
              <p className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-xs text-muted-foreground">
                Escolha o tipo do ativo na aba Geral.
              </p>
            ) : (
              <>
                {editing ? (
                  <div className="grid grid-cols-2 gap-3">
                    <ReadOnly label="Ticker" value={editing.ticker ?? "Sem ticker · saldo"} mono />
                    <ReadOnly label="Moeda base" value={editing.baseCurrency} mono />
                    {editing.unitPriceBrl !== null ? (
                      <ReadOnly label={`Cotação de ${month.label}`} value={formatPriceBrl(editing.unitPriceBrl)} mono />
                    ) : null}
                  </div>
                ) : null}

                {market && kind ? (
                  <>
                    {kind === "treasury" ? (
                      <Field label="Título do Tesouro">
                        <TreasuryPicker value={symbol} onSelect={(bond) => {
                          setTickerText(bond.symbol);
                          setMaturity(bond.maturityDate);
                          if (!assetName.trim()) setAssetName(bond.name);
                        }} />
                      </Field>
                    ) : <Field label="Ticker">
                      <input
                        aria-label="Ticker"
                        value={tickerText}
                        onChange={(event) => setTickerText(event.target.value.toUpperCase())}
                        autoCapitalize="characters"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={kind === "crypto" ? "ETH" : kind.startsWith("br") ? "GPCA11" : "VOO"}
                        className={cn(inputClass, "font-mono uppercase")}
                      />
                    </Field>}
                    <TickerStatus
                      kind={kind}
                      text={tickerText}
                      symbol={symbol}
                      check={check}
                      monthLabel={month.label}
                      isCurrent={month.isCurrent}
                    />
                    {coins && coins.length > 1 && symbol ? (
                      <Field label={`Moeda · ${coins.length} com o símbolo ${symbol}`}>
                        <Picker
                          aria-label="Moeda na CoinGecko"
                          options={coins.map((coin) => ({ value: coin.id, label: coin.name, hint: coin.id }))}
                          value={chosenCoinId ?? checkedCoinId ?? coins[0].id}
                          onValueChange={(id) => setCoinChoice({ symbol, id })}
                        />
                      </Field>
                    ) : null}
                    {showPriceField ? (
                      <div className="space-y-1.5">
                        <Field label={treasury ? "Preço do título (R$)" : "Cotação em R$"}>
                          <input
                            aria-label={treasury ? "Preço do título" : "Cotação em R$"}
                            inputMode="decimal"
                            value={manualPrice}
                            onChange={(event) => setManualPrice(event.target.value)}
                            placeholder={officialTreasuryPrice !== null ? formatNumberText(officialTreasuryPrice) : "0,00"}
                            className={cn(
                              inputClass,
                              "text-right font-mono",
                              manualPrice.trim() !== "" && (manualPriceValue === null || manualPriceValue <= 0) && "border-destructive",
                            )}
                          />
                        </Field>
                        {officialTreasuryPrice !== null ? (
                          <p className="text-[length:var(--fs-11)] leading-5 text-muted-foreground" data-testid="treasury-price-hint">
                            {ownTreasuryPrice
                              ? `Vale o seu preço, só para você neste mês. O oficial é ${formatPriceBrl(officialTreasuryPrice)}.`
                              : `Preço oficial: ${formatPriceBrl(officialTreasuryPrice)}. Deixe em branco para usá-lo ou digite o seu.`}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : null}

                {!editing ? <Field label="Nome do ativo"><input aria-label="Nome do ativo" value={assetName} onChange={(event) => setAssetName(event.target.value)} autoComplete="off" placeholder={market ? "Como ETF - VOO" : "Como CDB Banco X"} className={inputClass} /></Field> : null}
                {!editing ? <div className="space-y-3 border-t border-border/60 pt-4">
                  {treasury ? (
                    <Field label="Informar a posição por">
                      <Picker
                        aria-label="Informar a posição por"
                        options={[
                          { value: "quantity", label: "Quantidade de títulos" },
                          { value: "amount", label: "Valor da posição (R$)", hint: "saldo no banco" },
                        ]}
                        value={valueKind}
                        onValueChange={(next) => setValueKind(next as "quantity" | "amount")}
                      />
                    </Field>
                  ) : null}
                  <Field label={valueLabel}><input aria-label={valueLabel} inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} className={cn(inputClass, "text-right font-mono")} /></Field>
                  {usdCostApplies ? (
                    <Field label="Custo total em US$ (opcional)">
                      <input aria-label="Custo total em US$" inputMode="decimal" value={costUsd} onChange={(event) => setCostUsd(event.target.value)} className={cn(inputClass, "text-right font-mono")} />
                      <p className="mt-1 text-[length:var(--fs-11)] leading-5 text-muted-foreground">Como no recibo da corretora. Vazio, o custo é estimado pelo dólar do dia e o rendimento em dólar fica aproximado.</p>
                    </Field>
                  ) : null}
                  {impliedQuantity !== null ? (
                    <p className="font-mono text-sm text-primary" data-testid="position-form-total">
                      {formatNumberText(impliedQuantity, 6)} títulos <span className="text-[length:var(--fs-11)] text-muted-foreground">pelo preço de {formatPriceBrl(price ?? 0)}</span>
                    </p>
                  ) : quoted && !amountMode && positionTotal !== null ? (
                    <p className="font-mono text-sm text-primary" data-testid="position-form-total">{formatBrl(positionTotal)} <span className="text-[length:var(--fs-11)] text-muted-foreground">{ownTreasuryPrice ? "pelo seu preço" : "pela cotação conferida"}</span></p>
                  ) : null}
                </div> : null}
                {!editing && baseCurrency ? <ReadOnly label="Moeda base" value={baseCurrency} mono /> : null}

                {/* Na inclusão, o vencimento faz parte da identidade do ativo:
                    um título de mesmo nome e outro prazo é um ativo novo. */}
                {canEditMaturity ? (
                  <Field label="Vencimento (opcional)">
                    <DatePicker
                      aria-label="Vencimento"
                      value={maturity}
                      min="2000-01-01"
                      max="2100-12-31"
                      onChange={setMaturity}
                      clearable
                    />
                  </Field>
                ) : null}
                {treasuryMaturity ? <ReadOnly label="Vencimento do título" value={treasuryMaturity.split("-").reverse().join("/")} mono /> : null}

                {editing || isNewAsset ? (
                  <Field label="Liquidez (opcional)">
                    <LiquidityPicker value={liquidity} onChange={setLiquidity} />
                  </Field>
                ) : catalogAsset ? (
                  <ReadOnly label="Liquidez do ativo" value={catalogAsset.liquidity ?? "Não informada"} />
                ) : null}
              </>
            )}
          </Tabs.Panel>

          <Tabs.Panel value="rateio" className="outline-none">
            {!editing ? <FlowHeading title="Defina o rateio" description="Confirme a classificação que será usada nas metas da carteira. Os pesos precisam somar 100%." /> : null}
            {editing ? (
              <p className="text-[length:var(--fs-11)] leading-5 text-muted-foreground">
                Divida a posição entre classificações. A soma dos pesos precisa dar 100%.
              </p>
            ) : null}
            <div className="mt-3 space-y-2.5">
              {allocationRows.map((row, index) => (
                <div key={row.key} className="rounded-xl border border-border/70 bg-background/30 p-3" data-allocation-row>
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full" style={{ backgroundColor: categoryColor(row.assetClass) }} />
                    <span className="text-[length:var(--fs-10)] tracking-[0.1em] text-muted-foreground uppercase">
                      Classificação {index + 1}
                    </span>
                    {allocationRows.length > 1 ? (
                      <button
                        type="button"
                        aria-label={`Remover classificação ${index + 1}`}
                        onClick={() => changeRows((current) => current.filter((entry) => entry.key !== row.key))}
                        className="ml-auto grid size-7 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <TrashIcon aria-hidden="true" size={13} />
                      </button>
                    ) : null}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_88px]">
                    <Field label="Classe">
                      <AllocationPicker
                        label={`Classe da classificação ${index + 1}`}
                        values={ASSET_CLASSES}
                        value={row.assetClass}
                        onChange={(next) => updateRow(row.key, "assetClass", next)}
                      />
                    </Field>
                    <Field label="Subclasse">
                      <AllocationPicker
                        label={`Subclasse da classificação ${index + 1}`}
                        values={subclassesOf(row.assetClass)}
                        value={row.subclass}
                        onChange={(next) => updateRow(row.key, "subclass", next)}
                        placeholder={row.assetClass ? "Escolha" : "Escolha a classe"}
                        disabled={!row.assetClass}
                      />
                    </Field>
                    <Field label="Resgate">
                      <RedemptionPicker
                        label={`Resgate da classificação ${index + 1}`}
                        values={redemptionsOf(row.assetClass)}
                        value={row.duration}
                        onChange={(next) => updateRow(row.key, "duration", next)}
                        disabled={!row.assetClass}
                      />
                    </Field>
                    <Field label="Peso (%)">
                      <input
                        aria-label={`Peso da classificação ${index + 1}`}
                        inputMode="decimal"
                        value={row.weight}
                        onChange={(event) => updateRow(row.key, "weight", event.target.value)}
                        className={cn(inputClass, "text-right font-mono")}
                      />
                    </Field>
                  </div>
                  {rowIndexer(row) ? (
                    <RateField
                      index={index}
                      indexer={rowIndexer(row)!}
                      value={row.rate}
                      onChange={(next) => updateRow(row.key, "rate", next)}
                    />
                  ) : null}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                changeRows((current) => [
                  ...current,
                  {
                    key: nextRowKey,
                    assetClass: "",
                    subclass: "",
                    duration: "",
                    weight: formatWeight(Math.max(100 - weightSum, 0)),
                    rate: "",
                  },
                ]);
                setNextRowKey((key) => key + 1);
              }}
              className="mt-2.5 inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <PlusIcon aria-hidden="true" size={13} weight="bold" />
              Adicionar classificação
            </button>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
              <div
                className={cn("h-full rounded-full transition-[width] duration-200", balanced ? "bg-primary" : "bg-warning-foreground")}
                style={{ width: `${Math.min(weightSum, 100)}%` }}
              />
            </div>
            <p
              aria-live="polite"
              className={cn("mt-2 text-xs font-medium", balanced ? "text-primary" : "text-warning-foreground")}
            >
              Soma: {formatWeight(weightSum)}%
              {balanced ? "" : weightSum < 100 ? ` · faltam ${formatWeight(100 - weightSum)}%` : ` · sobram ${formatWeight(weightSum - 100)}%`}
            </p>
            {incomeAvailable ? (
              <AutoIncomeToggle
                automatic={autoIncome}
                onAutomaticChange={setAutoIncome}
                appliedOn={editing ? null : appliedOn}
                onAppliedOnChange={setAppliedOn}
                month={month}
              />
            ) : null}
          </Tabs.Panel>
          {!editing ? <Tabs.Panel value="revisar" className="space-y-5 outline-none">
            <FlowHeading title="Confira sua nova posição" description="Revise os dados e o saldo atual antes de cadastrar. Você pode voltar para fazer ajustes." />
            <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-b border-border/60 pb-5">
              <ReviewValue label="Ativo" value={typedName} />
              <ReviewValue label="Instituição" value={institutionName ?? "—"} />
              <ReviewValue label="Tipo" value={definition?.label ?? "—"} />
              <ReviewValue label={valueLabel} value={value} mono />
              {symbol ? <ReviewValue label="Ticker" value={symbol} mono /> : null}
              {price !== null ? <ReviewValue label={ownTreasuryPrice || (treasury && needsManualPrice) ? "Preço informado" : "Cotação conferida"} value={formatPriceBrl(price)} mono /> : null}
              {impliedQuantity !== null ? <ReviewValue label="Quantidade de títulos" value={formatNumberText(impliedQuantity, 6)} mono /> : null}
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Valor da posição</span><strong className="font-mono text-xl font-medium text-primary">{positionTotal !== null ? formatBrl(positionTotal) : "—"}</strong></div>
            <div className="space-y-2 border-t border-border/60 pt-4 text-xs text-muted-foreground">
              {allocationRows.map((row) => <p key={row.key} className="flex justify-between gap-3"><span className="min-w-0">{row.assetClass} · {row.subclass} · {row.duration}{rowRate(row) ? ` · ${rowRate(row)}${rowIndexer(row) === "CDI" ? "% do CDI" : "% ao ano"}` : ""}</span><span className="shrink-0 font-mono text-foreground">{row.weight}%</span></p>)}
              <p>Estratégia: {strategy || "Sem estratégia"}</p>
              {wantsAutoIncome ? <p>Rendimento automático desde {appliedOn.split("-").reverse().join("/")}</p> : null}
              {maturityDate ? <p>Vencimento: {maturityDate.split("-").reverse().join("/")}</p> : null}
            </div>
          </Tabs.Panel> : null}
        </div>
      </Tabs.Root>

      {/* A contagem de pendências fica no rodapé para os testes, que rodam
          sobre os dados reais, saberem se o formulário está pronto sem salvar. */}
      <footer
        data-issue-count={issues.length}
        className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/70 px-5 py-4 sm:px-6"
      >
        <div className="min-w-0 flex-1 basis-56" aria-live="polite">
          {error ? (
            <p role="alert" className="flex items-start gap-1.5 text-[length:var(--fs-11)] leading-snug text-destructive">
              <XCircleIcon aria-hidden="true" className="mt-px shrink-0" size={13} weight="fill" />
              {error}
            </p>
          ) : visibleIssue ? (
            <p className="flex items-start gap-1.5 text-[length:var(--fs-11)] leading-snug text-warning-foreground" data-testid="position-form-issue">
              <WarningCircleIcon aria-hidden="true" className="mt-px shrink-0" size={13} weight="fill" />
              {TABS.find((entry) => entry.key === visibleIssue.tab)?.label}: {visibleIssue.message}
            </p>
          ) : null}
        </div>
        <div className="ml-auto flex gap-2">
          {editing || flowStep === 0 ? <Dialog.Close className={secondaryButtonClass} disabled={isSaving}>Cancelar</Dialog.Close> : <button type="button" onClick={() => { setTab(flowKeys[flowStep - 1]); setShowIssues(false); }} disabled={isSaving} className={secondaryButtonClass}>Voltar</button>}
          {!editing && tab !== "revisar" ? <button type="button" onClick={nextStep} className={primaryButtonClass}>Continuar</button> : <button type="button" onClick={submit} disabled={isSaving} className={primaryButtonClass}>
            {isSaving ? <CircleNotchIcon aria-hidden="true" className="animate-spin" size={14} weight="bold" /> : null}
            {isSaving ? "Salvando…" : editing ? "Salvar" : "Adicionar posição"}
          </button>}
        </div>
      </footer>
    </>
  );
}

function ReviewValue({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="min-w-0"><dt className="text-[length:var(--fs-10)] tracking-[0.06em] text-muted-foreground uppercase">{label}</dt><dd className={cn("mt-1.5 break-words text-sm leading-5 text-foreground", mono && "font-mono")}>{value}</dd></div>;
}

function ReadOnly({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <span className="mb-1 block text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <p
        className={cn(
          "flex h-9 items-center truncate rounded-lg border border-border/60 bg-white/[0.02] px-2.5 text-xs text-foreground/80",
          mono && "font-mono",
        )}
      >
        {value}
      </p>
    </div>
  );
}

/** Saldos sem cotação e saldos em dólar aceitam vencimento (spec 040). */
function allowsMaturityOf(position: Pick<MonthPosition, "quoteSymbol">) {
  return !position.quoteSymbol || position.quoteSymbol === USD_SYMBOL;
}

function editableValue(position: MonthPosition) {
  return (position.quoteSymbol ? position.quantityText : position.totalBrl.toFixed(2)).replace(".", ",");
}

function formatWeight(value: number) {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 4, useGrouping: false });
}

/**
 * Conta da instituição escolhida: a "Principal", ou a primeira; numa
 * instituição sem conta ou nova, uma conta "Principal" criada ao salvar.
 */
function resolveAccount(
  institutionValue: string | null,
  createdInstitution: { key: string; name: string } | null,
  catalog: EditingCatalog,
): { accountId: string; newAccount?: undefined } | { accountId?: undefined; newAccount: { institutionId: string | null; institutionName: string | null; name: string } } | null {
  if (!institutionValue) {
    return null;
  }

  if (institutionValue.startsWith(NEW_INSTITUTION)) {
    return createdInstitution
      ? { newAccount: { institutionId: null, institutionName: createdInstitution.name, name: DEFAULT_ACCOUNT_NAME } }
      : null;
  }

  const accounts = catalog.accounts.filter((account) => account.institutionId === institutionValue);
  const principal =
    accounts.find((account) => normalizeKey(account.name) === normalizeKey(DEFAULT_ACCOUNT_NAME)) ?? accounts[0];

  return principal
    ? { accountId: principal.id }
    : { newAccount: { institutionId: institutionValue, institutionName: null, name: DEFAULT_ACCOUNT_NAME } };
}

type TickerCheckState = (
  | { state: "idle" }
  | { state: "checking" }
  | { state: "error"; retry: () => void }
  | { state: "done"; response: TickerCheckResponse }
) & { refresh: () => void };

/**
 * Confere o ticker no provedor do tipo escolhido, meio segundo depois da última
 * tecla. Um texto que mudou cancela a consulta anterior, e só o resultado do
 * texto atual é mostrado.
 */
function useTickerCheck(
  monthId: string,
  kind: AssetKind | null,
  symbol: string | null,
  coinId: string | null,
): TickerCheckState {
  const key = kind && symbol ? `${kind}:${symbol}:${coinId ?? ""}` : null;
  const [result, setResult] = useState<{ key: string; response: TickerCheckResponse | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key || !kind || !symbol) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/quotes/ticker-check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ monthId, kind, ticker: symbol, ...(coinId ? { coinId } : {}) }),
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => null)) as TickerCheckResponse | null;
        if (!controller.signal.aborted) setResult({ key, response: payload && "status" in payload ? payload : null });
      } catch {
        if (!controller.signal.aborted) {
          setResult({ key, response: null });
        }
      }
    }, CHECK_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, kind, symbol, coinId, monthId, attempt]);

  const refresh = () => { setResult(null); setAttempt((value) => value + 1); };
  if (!key) {
    return { state: "idle", refresh };
  }

  if (result?.key !== key) {
    return { state: "checking", refresh };
  }

  if (!result.response) {
    return {
      state: "error",
      retry: refresh,
      refresh,
    };
  }

  return { state: "done", response: result.response, refresh };
}

function TickerStatus({
  kind,
  text,
  symbol,
  check,
  monthLabel,
  isCurrent,
}: {
  kind: AssetKind;
  text: string;
  symbol: string | null;
  check: TickerCheckState;
  monthLabel: string;
  isCurrent: boolean;
}) {
  const provider = providerLabel(ASSET_KIND_DEFINITIONS[kind].provider ?? "provider");
  let content: ReactNode;

  if (!text.trim()) {
    content = <StatusLine tone="muted">{tickerHint(kind)}</StatusLine>;
  } else if (!symbol && ASSET_KIND_DEFINITIONS[kind].provider === "yahoo" && /^[A-Z0-9]{1,4}$/.test(text.trim())) {
    // Na B3 só o ticker completo é conferido; "PETR" ainda está sendo digitado.
    content = <StatusLine tone="muted">Digite o ticker completo, como PETR4 ou GPCA11.</StatusLine>;
  } else if (!symbol) {
    content = <StatusLine tone="error">Ticker inválido para {ASSET_KIND_DEFINITIONS[kind].label}.</StatusLine>;
  } else if (check.state === "checking" || check.state === "idle") {
    content = <StatusLine tone="checking">Verificando {symbol} no {provider}…</StatusLine>;
  } else if (check.state === "error") {
    content = (
      <StatusLine tone="warning">
        Não foi possível conferir o ticker agora.{" "}
        <button
          type="button"
          onClick={check.retry}
          className="inline-flex items-center gap-1 font-semibold underline-offset-2 outline-none hover:underline focus-visible:underline"
        >
          <ArrowClockwiseIcon aria-hidden="true" size={11} weight="bold" />
          Tentar de novo
        </button>
      </StatusLine>
    );
  } else {
    const response = check.response;

    switch (response.status) {
      case "found":
        content = (
          <StatusLine tone="success">
            {symbol} encontrado{response.name ? ` (${response.name})` : ""} no {providerLabel(response.provider)}:{" "}
            {formatPriceBrl(response.priceBrl)} hoje.
            {isCurrent ? null : ` Informe a cotação de ${monthLabel}.`}
          </StatusLine>
        );
        break;
      case "known":
        content = (
          <StatusLine tone="success">
            {symbol} já tem cotação nesta competência: {formatPriceBrl(response.priceBrl)}.
          </StatusLine>
        );
        break;
      case "unavailable":
        content = (
          <StatusLine tone="warning">
            {providerLabel(response.provider)} indisponível: {response.message} Informe a cotação para salvar.
          </StatusLine>
        );
        break;
      case "not-found":
      case "conflict":
      case "invalid":
        content = <StatusLine tone="error">{response.message}</StatusLine>;
        break;
    }
  }

  return (
    <div aria-live="polite" data-ticker-status={check.state === "done" ? check.response.status : check.state}>
      {content}
    </div>
  );
}

function StatusLine({
  tone,
  children,
}: {
  tone: "muted" | "checking" | "success" | "warning" | "error";
  children: ReactNode;
}) {
  const icon =
    tone === "checking" ? (
      <CircleNotchIcon aria-hidden="true" className="mt-px shrink-0 animate-spin" size={13} weight="bold" />
    ) : tone === "success" ? (
      <CheckCircleIcon aria-hidden="true" className="mt-px shrink-0" size={13} weight="fill" />
    ) : tone === "warning" ? (
      <WarningCircleIcon aria-hidden="true" className="mt-px shrink-0" size={13} weight="fill" />
    ) : tone === "error" ? (
      <XCircleIcon aria-hidden="true" className="mt-px shrink-0" size={13} weight="fill" />
    ) : null;

  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-[length:var(--fs-11)] leading-snug",
        tone === "success" && "text-primary",
        tone === "warning" && "text-warning-foreground",
        tone === "error" && "text-destructive",
        (tone === "muted" || tone === "checking") && "text-muted-foreground",
      )}
    >
      {icon}
      <span>{children}</span>
    </p>
  );
}

const NUMBER_TEXT_FORMATS = new Map<number, Intl.NumberFormat>();

/** Número em pt-BR sem símbolo de moeda, como sugestão de campo ou quantidade. */
function formatNumberText(value: number, digits = 8) {
  let format = NUMBER_TEXT_FORMATS.get(digits);

  if (!format) {
    format = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: Math.min(2, digits), maximumFractionDigits: digits });
    NUMBER_TEXT_FORMATS.set(digits, format);
  }

  return format.format(value);
}

/** Dia da aplicação sugerido: hoje, dentro da competência; num mês passado, o último dia dele. */
function defaultAppliedOn(referenceDate: Date) {
  const first = referenceDate.toISOString().slice(0, 10);
  const last = new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return today < first ? first : today > last ? last : today;
}

/**
 * Rentabilidade e rendimento automático (spec 079), na aba Rateio: a taxa é
 * opcional, e passa a ser obrigatória com o cálculo ligado. Numa aplicação
 * nova, o dia da aplicação diz desde quando o valor rende, como no banco.
 */
/**
 * Rentabilidade de uma classificação (spec 079), dentro do cartão dela: % do
 * CDI no pós-fixado, % ao ano no prefixado. Opcional; exigida pelo cálculo
 * automático.
 */
function RateField({
  index,
  indexer,
  value,
  onChange,
}: {
  index: number;
  indexer: AutoIncomeIndexer;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3 border-t border-border/50 pt-3" data-testid="allocation-rate">
      <span className="text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Rentabilidade</span>
      <label className="relative block w-36 shrink-0">
        <input
          aria-label={`Rentabilidade da classificação ${index + 1}`}
          inputMode="decimal"
          value={value}
          placeholder={indexer === "CDI" ? "100" : "12,5"}
          onChange={(event) => onChange(event.target.value)}
          className={cn(field({ size: "compact" }), "pr-16 text-right font-mono")}
        />
        <span className={cn("pointer-events-none absolute inset-y-0 right-2.5 flex items-center", adornmentClass)}>
          {indexer === "CDI" ? "% CDI" : "% a.a."}
        </span>
      </label>
    </div>
  );
}

/**
 * Rendimento automático da posição (spec 079), numa linha discreta abaixo do
 * rateio; numa inclusão, com o dia da aplicação, desde quando o valor rende.
 */
function AutoIncomeToggle({
  automatic,
  onAutomaticChange,
  appliedOn,
  onAppliedOnChange,
  month,
}: {
  automatic: boolean;
  onAutomaticChange: (value: boolean) => void;
  appliedOn: string | null;
  onAppliedOnChange: (value: string) => void;
  month: PositionFormMonth;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2" data-testid="auto-income">
      <label className="flex cursor-pointer items-center gap-2.5 text-xs text-foreground">
        <input
          type="checkbox"
          checked={automatic}
          onChange={(event) => onAutomaticChange(event.target.checked)}
          className="size-4 shrink-0 accent-primary"
        />
        Calcular rendimento automaticamente
      </label>
      {automatic && appliedOn !== null ? (
        <div className="flex items-center gap-2">
          <span className="text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Aplicado em</span>
          <div className="w-40">
            {/* Uma aplicação antiga entra com o valor e o dia originais e rende desde ele, como no banco. */}
            <DatePicker aria-label="Dia da aplicação" value={appliedOn} min="2000-01-01" max={defaultAppliedOn(month.referenceDate)} onChange={onAppliedOnChange} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
