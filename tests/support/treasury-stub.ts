import type { TreasuryBook } from "@/modules/quotes/domain/treasury";

// Títulos inventados no lugar do arquivo público do Tesouro, para o teste não sair para a rede. Importe antes do que lê
// `readTreasuryBook`: o carregador é escolhido na carga do módulo.
const bond = (type: string, maturityDate: string, value: number) => ({
  symbol: `TD:${type.toUpperCase().replace(/[^A-Z0-9]+/g, "-")}:${maturityDate}`,
  providerId: `${type}|${maturityDate}`,
  name: `${type} ${maturityDate.slice(0, 4)}`,
  type,
  maturityDate,
  points: [{ day: "2026-01-02", value }],
});

const bonds = [bond("Tesouro Selic", "2091-03-01", 15000.5), bond("Tesouro Prefixado", "2092-01-01", 700.25), bond("Tesouro Prefixado", "2020-01-01", 1000)];

(globalThis as unknown as { treasuryBookLoader: () => Promise<TreasuryBook> }).treasuryBookLoader = async () => ({ series: new Map(bonds.map((entry) => [entry.symbol, entry])) });
