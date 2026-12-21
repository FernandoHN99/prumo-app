import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { calendarDay, toDateKey } from "@/modules/quotes/domain/calendar";
import { getTreasuryCatalog, TREASURY_SOURCE_URL } from "@/modules/quotes/domain/treasury";
import { describeProviderError } from "@/modules/quotes/infrastructure/http";
import { readTreasuryBook } from "@/modules/quotes/infrastructure/treasury";

export const dynamic = "force-dynamic";

// Catálogo público oficial, consultável só pela sessão do app. Não escreve
// cotações nem dados da carteira; seleção por tipo e vencimento exatos.
export async function GET() {
  const unauthorized = await rejectWithoutModule("INVESTMENTS");
  if (unauthorized) return unauthorized;

  try {
    const bonds = getTreasuryCatalog(await readTreasuryBook(), toDateKey(calendarDay(new Date())));
    return Response.json({ bonds, source: TREASURY_SOURCE_URL, valuation: "market" });
  } catch (error) {
    const described = describeProviderError(error);
    return Response.json({ bonds: [], code: described.code, message: `Não foi possível carregar os títulos do Tesouro. ${described.message}` }, { status: 503 });
  }
}
