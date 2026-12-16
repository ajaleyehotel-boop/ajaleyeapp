export function isDrinkItem(item:{name:string;category:string;productionClass?:"FOOD"|"DRINK"|null}){
 if(item.productionClass)return item.productionClass==="DRINK";
 return /drink|beverage|beer|wine|spirit|cocktail|juice/i.test(item.category)||/\b(water|chapman|beer|wine|juice|whisky|whiskey|vodka|gin|coke|fanta|sprite)\b/i.test(item.name);
}
export function defaultPaymentPoint(location:string){return ["INDOOR_BAR","LOUNGE"].includes(location)?"INDOOR_BAR":"RECEPTION"}
export function isStaffTestAccess(staffId:string|null,host:string,enabled:string|undefined,propertyId?:string){
 const configured=enabled==="1"||enabled==="true";
 const local=/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
 const disposable=propertyId?.startsWith("AJAL_TEST_WEEK_")??false;
 return process.env.NODE_ENV!=="production"&&configured&&local&&(staffId==="ST-BUILD-001"||disposable);
}
export function productionNeedsReason(ordered:number,p:{prepared:number;rejected:number;extras:number;remakes:number;waste:number}){return p.prepared>ordered||p.rejected+p.extras+p.remakes+p.waste>0}
export function quantitiesReady(items:{quantity:number;prepared:number}[]){return items.length>0&&items.every(i=>i.prepared>=i.quantity)}
