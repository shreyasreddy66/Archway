import { setAssetPath } from "@esri/calcite-components";

export const calciteAssetPath = "/assets/calcite/";

export const configureCalciteAssets = (
  setPath: (path: string) => void = setAssetPath,
): void => {
  setPath(calciteAssetPath);
};
