import { CALCULATOR_TOOLS } from "@/modules/mcp/application/calculator-tools";
import { DIET_FILE_TOOLS } from "@/modules/mcp/application/diet-file-tools";
import { DIET_READ_TOOLS, DIET_WRITE_TOOLS } from "@/modules/mcp/application/diet-tools";
import { HEALTH_READ_TOOLS, HEALTH_WRITE_TOOLS } from "@/modules/mcp/application/health-tools";
import { INCOME_FILE_TOOLS } from "@/modules/mcp/application/income-file-tools";
import { INCOME_READ_TOOLS } from "@/modules/mcp/application/income-tools";
import { PLANNING_READ_TOOLS } from "@/modules/mcp/application/planning-tools";
import { POSITION_READ_TOOLS } from "@/modules/mcp/application/position-tools";
import { RECOVERY_READ_TOOLS } from "@/modules/mcp/application/recovery-tools";
import type { ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { READ_TOOLS } from "@/modules/mcp/application/tools";
import { TRAINING_READ_TOOLS } from "@/modules/mcp/application/training-tools";
import { FAMILY_WRITE_TOOLS } from "@/modules/mcp/application/write-tools-family";
import { INCOME_WRITE_TOOLS } from "@/modules/mcp/application/write-tools-income";
import { INVESTMENT_WRITE_TOOLS } from "@/modules/mcp/application/write-tools-investments";

// Todas as ferramentas do servidor MCP, na ordem em que aparecem em tools/list. As de escrita (spec 111)
// só são listadas e só executam para conexões com o escopo `escrita`. Gastos familiares, Recebimentos
// (com as horas extras) Saúde (spec 120) e Dieta (spec 137) exigem a área ligada em cada chamada, como a Previdência e a Projeção
// (spec 127, só leitura).
export const TOOLS: readonly ToolDefinition[] = [
  ...READ_TOOLS,
  ...PLANNING_READ_TOOLS,
  ...HEALTH_READ_TOOLS,
  ...DIET_READ_TOOLS,
  ...TRAINING_READ_TOOLS,
  ...POSITION_READ_TOOLS,
  ...INCOME_READ_TOOLS,
  ...CALCULATOR_TOOLS,
  ...RECOVERY_READ_TOOLS,
  ...INVESTMENT_WRITE_TOOLS,
  ...FAMILY_WRITE_TOOLS,
  ...INCOME_WRITE_TOOLS,
  ...HEALTH_WRITE_TOOLS,
  ...DIET_WRITE_TOOLS,
  ...DIET_FILE_TOOLS,
  ...INCOME_FILE_TOOLS,
];
