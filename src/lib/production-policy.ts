export type ProductionStage="NEW"|"ACCEPTED"|"PREPARING"|"READY"|"COLLECTED";
export type ProductionDepartment="KITCHEN"|"INDOOR_BAR"|"LOUNGE";
export type QuantityEvent="RECEIVED"|"PREPARED"|"REJECTED"|"EXTRA"|"REMAKE"|"WASTE"|"ISSUED";
const transitions:Record<ProductionStage,ProductionStage[]>={NEW:["ACCEPTED"],ACCEPTED:["PREPARING"],PREPARING:["READY"],READY:["COLLECTED"],COLLECTED:[]};
export function assertProductionTransition(current:ProductionStage,next:ProductionStage){if(!transitions[current].includes(next))throw Error("INVALID_PRODUCTION_TRANSITION")}
export function destinationForProduct(input:{productionClass:"FOOD"|"DRINK"|null;serviceLocation:string;requestedDestination:string}):ProductionDepartment{
 if(!input.productionClass)throw Error("PRODUCTION_CLASS_REQUIRED");if(input.productionClass==="FOOD")return"KITCHEN";
 if(input.serviceLocation==="INDOOR_BAR")return"INDOOR_BAR";if(input.serviceLocation==="LOUNGE")return"LOUNGE";
 if(input.requestedDestination==="INDOOR_BAR"||input.requestedDestination==="LOUNGE")return input.requestedDestination;throw Error("DRINK_DESTINATION_REQUIRED");
}
export function productionTotals(events:{type:string;quantity:unknown}[]){const total=(type:QuantityEvent)=>events.filter(e=>e.type===type).reduce((sum,e)=>sum+Number(e.quantity??0),0);return{received:total("RECEIVED"),prepared:total("PREPARED"),rejected:total("REJECTED"),extra:total("EXTRA"),remake:total("REMAKE"),waste:total("WASTE"),issued:total("ISSUED"),issueRecorded:events.some(e=>e.type==="ISSUED")}}
export function itemReady(ordered:number,events:{type:string;quantity:unknown}[]){const t=productionTotals(events);return t.prepared-t.rejected-t.waste>=ordered}
