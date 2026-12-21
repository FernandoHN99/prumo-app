import type { CatalogRepository } from "@/modules/portfolio/application/ports/month-editing";
import { planAssetAttributes, type AssetAttributes, type AssetState } from "@/modules/portfolio/domain/asset-attributes";
import { AssetAttributeError } from "@/modules/portfolio/domain/rate-input";

/**
 * Aplica nome, liquidez, vencimento e as flags ao ativo (spec 043), na transação da edição da posição. A chave nova não
 * pode ser de outro ativo. Devolve o estado anterior quando algo mudou, para o desfazer, ou nulo.
 */
export async function applyAssetAttributes(catalog: CatalogRepository, assetId: string, next: AssetAttributes): Promise<AssetState | null> {
  const asset = await catalog.assetForAttributes(assetId);

  if (!asset) {
    throw new AssetAttributeError("Ativo não encontrado.");
  }

  const plan = planAssetAttributes(asset, next);

  if (!plan) {
    return null;
  }

  if (plan.data.normalizedKey !== asset.normalizedKey) {
    const owner = await catalog.keyOwner(plan.data.normalizedKey);

    if (owner && owner !== asset.id) {
      throw new AssetAttributeError(plan.data.maturityDate ? "Já existe um ativo com este nome e este vencimento." : "Já existe um ativo com este nome.");
    }
  }

  await catalog.updateAttributes(asset.id, plan.data);
  return plan.previous;
}

/** Volta o ativo ao estado de antes da edição, se a chave antiga ainda estiver livre. */
export async function restoreAssetAttributes(catalog: CatalogRepository, state: AssetState) {
  const owner = await catalog.keyOwner(state.normalizedKey);

  if (owner && owner !== state.id) {
    throw new AssetAttributeError("Outro ativo passou a usar o nome anterior; o desfazer não é possível.");
  }

  const { id, ...data } = state;
  await catalog.updateAttributes(id, data);
}
