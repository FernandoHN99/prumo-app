import { z } from "zod";

import { ASSET_KINDS } from "@/modules/portfolio/domain/asset-kinds";
import { ASSET_TYPES } from "@/modules/portfolio/domain/classification";
import { TRANSACTION_KINDS } from "@/modules/portfolio/domain/position-transactions";

// Esquemas de entrada das operações de Investimentos (specs 026 a 079). Ficam fora dos arquivos
// `"use server"` (que só exportam funções assíncronas) para a tela, pelas Server Actions, e o MCP
// (spec 111) validarem exatamente o mesmo formato.

const value = z.string().trim().min(1).max(40);
const strategy = z.string().trim().max(60).nullable();
const monthScope = { monthId: z.string().uuid() };
const label = (max: number) => z.string().trim().min(1).max(max);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((entry) => entry >= "2000-01-01" && entry <= "2100-12-31" && !Number.isNaN(Date.parse(`${entry}T00:00:00Z`)));

// Rateio completo do formulário da posição (spec 043); o servidor confere a
// soma e a classificação fixa da spec 068.
const allocationsSchema = z
  .array(
    z.object({
      assetClass: z.string().max(80),
      subclass: z.string().max(80),
      duration: z.string().max(80),
      weightPercent: value,
      // Rentabilidade da classificação (spec 079): % do CDI ou taxa ao ano.
      ratePercent: z.string().trim().max(12).nullable().optional(),
    }),
  )
  .min(1)
  .max(20);

// Conta e ativo novos da inclusão (spec 026). O servidor ainda confere
// duplicados, o ticker pelo token da checagem e o vencimento.
const newAccountSchema = z
  .object({
    institutionId: z.string().uuid().nullable(),
    institutionName: label(60).nullable(),
    name: label(60),
  })
  .refine((account) => (account.institutionId === null) !== (account.institutionName === null));

const newAssetSchema = z.object({
  name: label(80),
  kind: z.enum(ASSET_KINDS),
  ticker: z.string().trim().max(120).nullable(),
  maturityDate: day.nullable(),
  liquidity: z.string().trim().max(30).nullable().optional(),
  quoteCheckToken: z.string().min(1).max(4096).nullable(),
  manualPriceBrl: value.nullable(),
  cashAccount: z.boolean().optional(),
  autoIncome: z.boolean().optional(),
  appliedOn: day.nullable().optional(),
});

export const addPositionSchema = z.object({
  ...monthScope,
  addition: z
    .object({
      accountId: z.string().uuid().optional(),
      newAccount: newAccountSchema.optional(),
      assetId: z.string().uuid().optional(),
      newAsset: newAssetSchema.optional(),
      value,
      valueKind: z.enum(["quantity", "amount"]).optional(),
      initialKind: z.enum(["OPENING", "CONTRIBUTION"]).optional(),
      executedPriceBrl: value.nullable().optional(),
      // Custo em US$ do saldo inicial ou do aporte de um ativo em dólar (spec 113).
      initialAmountUsd: value.nullable().optional(),
      initialExchangeRateBrl: value.nullable().optional(),
      strategy,
      allocations: allocationsSchema,
    })
    .refine((addition) => (addition.accountId === undefined) !== (addition.newAccount === undefined))
    .refine((addition) => (addition.assetId === undefined) !== (addition.newAsset === undefined)),
});

export const editPositionSchema = z.object({
  ...monthScope,
  // Sem quantidade nem saldo: o lápis edita só atributos (spec 057).
  edit: z.object({
    positionId: z.string().uuid(),
    strategy,
    allocations: allocationsSchema,
    asset: z.object({
      name: label(120),
      liquidity: z.string().trim().max(60).nullable(),
      maturityDate: day.nullable(),
      cashAccount: z.boolean().optional(),
      autoIncome: z.boolean().optional(),
      assetType: z.enum(ASSET_TYPES).optional(),
    }),
  }),
});

export const saveQuotesSchema = z.object({
  ...monthScope,
  quotes: z.array(z.object({ symbol: z.string().trim().min(1).max(120), valueBrl: value })).min(1).max(100),
});

export const transactionSchema = z.object({
  ...monthScope,
  transaction: z.object({
    positionId: z.string().uuid(),
    kind: z.enum(TRANSACTION_KINDS),
    occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    quantity: z.string().trim().max(40).nullable(),
    unitPriceBrl: z.string().trim().max(40).nullable(),
    // Vazio só numa compra ou venda de ativo em dólar com o valor em US$ (spec 113).
    amountBrl: z.string().trim().max(40),
    amountUsd: z.string().trim().max(40).nullable().optional(),
    exchangeRateBrl: z.string().trim().max(40).nullable().optional(),
    note: z.string().trim().max(200).nullable().optional(),
  }),
});

export const transactionRemovalSchema = z.object({ ...monthScope, transactionId: z.string().uuid() });
export const transactionUpdateSchema = transactionSchema.extend({ transactionId: z.string().uuid() });

export const liquidationSchema = z.object({
  ...monthScope,
  liquidation: z.object({
    positionId: z.string().uuid(),
    occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amountBrl: z.string().trim().min(1).max(40),
  }),
});

export const removePositionSchema = z.object({ ...monthScope, positionId: z.string().uuid() });

export const setMonthOpenSchema = z.object({ monthId: z.string().uuid(), open: z.boolean() });

export const targetPlanSchema = z.object({
  targets: z
    .array(z.object({ key: z.string().min(1).max(200), percent: z.string().trim().min(1).max(20) }))
    .min(1)
    .max(200),
  tolerance: z.string().trim().min(1).max(20),
  // Início de "Tudo" e da Projeção (spec 140), "AAAA-MM"; null volta à primeira competência; ausente não muda.
  periodStart: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .nullable()
    .optional(),
});
