import { expect, type Page } from "@playwright/test";

// Os cenários que abrem uma posição não podem depender de um ativo do usuário
// dos testes (a carteira de cada banco tem os dela): leem a primeira posição da
// lista ou procuram, só por leitura, um ativo com o que o cenário precisa.

/** O nome da primeira posição da lista de Posições da competência. */
export async function firstPositionName(page: Page, month = "2026-09") {
  await page.goto(`/posicoes?mes=${month}`);
  const link = page.getByTestId("position-row").first().getByRole("link").first();
  await expect(link).toBeVisible();
  return (await link.innerText()).trim();
}

type BackupTables = {
  portfolioMonths: { id: string; referenceDate: string }[];
  positions: { id: string; portfolioMonthId: string; accountId: string; assetId: string }[];
  assets: { id: string; name: string }[];
  positionTransactions: { positionId: string; kind: string }[];
};

/**
 * Um ativo da competência cujas movimentações (na conta, em todos os meses) têm todos os
 * tipos pedidos, lido do backup; `null` se nenhum tem.
 */
export async function assetWithMovementKinds(page: Page, kinds: string[], month = "2026-09") {
  const response = await page.request.get("/api/backup");
  const { tables } = (await response.json()) as { tables: BackupTables };
  const monthRow = tables.portfolioMonths.find((entry) => entry.referenceDate.slice(0, 7) === month);

  if (!monthRow) {
    return null;
  }

  const byPosition = new Map(tables.positions.map((position) => [position.id, position]));
  const kindsOf = new Map<string, Set<string>>();

  for (const transaction of tables.positionTransactions) {
    const position = byPosition.get(transaction.positionId);

    if (position) {
      const key = `${position.accountId}:${position.assetId}`;
      kindsOf.set(key, (kindsOf.get(key) ?? new Set()).add(transaction.kind));
    }
  }

  const names = new Map(tables.assets.map((asset) => [asset.id, asset.name]));

  for (const position of tables.positions.filter((entry) => entry.portfolioMonthId === monthRow.id)) {
    const found = kindsOf.get(`${position.accountId}:${position.assetId}`);

    if (found && kinds.every((kind) => found.has(kind))) {
      return names.get(position.assetId) ?? null;
    }
  }

  return null;
}

type HeldBackupTables = {
  portfolioMonths: { id: string; referenceDate: string }[];
  positions: { portfolioMonthId: string; accountId: string; assetId: string; quantity: string }[];
  assets: { id: string; name: string; normalizedKey: string; maturityDate: string | null }[];
  accounts: { id: string; institutionId: string }[];
  institutions: { id: string; name: string }[];
};

/**
 * Um ativo com vencimento e posição na competência mais recente cuja identidade começa com
 * `keyPrefix` ("private:" é preso à instituição; "market:" vale em todas), com a instituição
 * dela e outra qualquer. Lido do backup; `null` se a carteira não tem.
 */
export async function heldAssetWithMaturity(page: Page, keyPrefix: string, keyPart = "") {
  const response = await page.request.get("/api/backup");
  const { tables } = (await response.json()) as { tables: HeldBackupTables };
  const latest = [...tables.portfolioMonths].sort((a, b) => b.referenceDate.localeCompare(a.referenceDate))[0];

  for (const position of tables.positions) {
    if (position.portfolioMonthId !== latest?.id || Number(position.quantity) <= 0) continue;
    const asset = tables.assets.find((entry) => entry.id === position.assetId);
    if (!asset?.maturityDate || !asset.normalizedKey.startsWith(keyPrefix) || !asset.normalizedKey.includes(keyPart)) continue;
    const institutionId = tables.accounts.find((account) => account.id === position.accountId)?.institutionId;
    const institution = tables.institutions.find((entry) => entry.id === institutionId)?.name;
    const other = tables.institutions.find((entry) => entry.id !== institutionId)?.name;
    if (!institution || !other) continue;

    return { name: asset.name, maturity: asset.maturityDate.slice(0, 10).split("-").reverse().join("/"), institution, other };
  }

  return null;
}
