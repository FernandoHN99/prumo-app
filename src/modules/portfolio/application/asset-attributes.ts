// Atributos do ativo (spec 043): desde a F4b da spec 142 a regra está em `domain/asset-attributes.ts` e a gravação no
// catálogo da edição. Este arquivo só reexporta, para quem já importa daqui.

export {
  planAssetAttributes,
  type AssetAttributes,
  type AssetAttributesPlan,
  type AssetCurrent,
  type AssetState,
} from "@/modules/portfolio/domain/asset-attributes";
export { MAX_ASSET_NAME_LENGTH } from "@/modules/portfolio/domain/month-edit-rules";
export { AssetAttributeError, parseCdiPercent, parseFixedRate } from "@/modules/portfolio/domain/rate-input";
