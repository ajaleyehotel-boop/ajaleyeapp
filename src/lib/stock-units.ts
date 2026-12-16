export const ingredientSkuPrefix = "INGREDIENT-";
export const kitchenUnits = ["kg", "g", "litre", "ml", "tuber", "bunch", "piece", "unit"] as const;
export const isCartonUnit = (unit: string) => /\bcartons?\b/i.test(unit);
export const saleProductFilter = { NOT: [{sku:{startsWith:ingredientSkuPrefix}},{sku:{startsWith:"LODGING-"}}] };

export function sharedInventoryStores<T extends {type:string;code:string}>(outlets:T[]){
  const bar=outlets.find(outlet=>outlet.type==="BAR"&&outlet.code==="BAR")??outlets.find(outlet=>outlet.type==="BAR");
  return outlets.filter(outlet=>outlet.type!=="BAR"||outlet===bar);
}
