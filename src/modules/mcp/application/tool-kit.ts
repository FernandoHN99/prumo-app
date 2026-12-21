import { z } from "zod";

import type { PrismaClient } from "@/generated/prisma/client";
import type { ExposedTable } from "@/modules/mcp/application/tables";

// Tipos e erro comuns às ferramentas do MCP (specs 109 e 111). Ficam à parte para as
// ferramentas de leitura (`tools.ts`) e as de escrita (`write-tools-*.ts`) não se importarem.

export class ToolInputError extends Error {}

/** Resposta de uma ferramenta: o texto JSON que o assistente lê. */
export type ToolOutput = { payload: unknown; table?: string; rows?: number };

export type ToolContext = {
  userId: string;
  db: PrismaClient;
  tables: ExposedTable[];
  /** Símbolos de cotação do usuário; lidos só quando a chamada precisa deles. */
  quoteSymbols(): Promise<string[]>;
};

/** O que a duas etapas mostra antes de gravar: nada é alterado para montá-lo. */
export type ToolPreview = { resumo: unknown };

export type ToolDefinition = {
  name: string;
  title: string;
  description: string;
  schema: z.ZodType;
  /** Trata dado sensível (Saúde, spec 120): uma falha interna vai para o log só com o tipo do erro. */
  sensitive?: boolean;
  /** `write` exige o escopo `escrita` na conexão (spec 111); o padrão é `read`. */
  access?: "read" | "write";
  /** Apaga, liquida ou fecha: anotada como destrutiva e, por padrão, em duas etapas. */
  destructive?: boolean;
  /** Quando só alguns pedidos pedem as duas etapas (ex.: fechar o mês, mas não reabri-lo). */
  requiresConfirmation?(args: never): boolean;
  /** Descreve o que seria afetado, sem gravar; obrigatório nas ferramentas em duas etapas. */
  preview?(args: never, context: ToolContext): Promise<ToolPreview>;
  run(args: never, context: ToolContext): Promise<ToolOutput>;
};

/** Campo das ferramentas em duas etapas: o código que a primeira chamada devolveu. */
export const confirmationField = z
  .string()
  .max(1024)
  .optional()
  .describe(
    "Só na segunda etapa: o codigo_de_confirmacao devolvido pela primeira chamada, depois que o usuário confirmou no chat. Sem ele, nada é gravado.",
  );
