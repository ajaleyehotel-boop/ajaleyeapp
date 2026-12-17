export type PendingOrder={id:string;staffId:string;body:Record<string,unknown>;createdAt:string;error?:string};
export function stationOrderBody(body: PendingOrder["body"]) {
  const result = { ...body };
  delete result.verificationToken;
  delete result.operatorId;
  delete result.shiftId;
  return result;
}
function db():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const r=indexedDB.open("ajaleye-orders",1);r.onupgradeneeded=()=>r.result.createObjectStore("outbox",{keyPath:"id"});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
export async function pendingOrders(staffId:string):Promise<PendingOrder[]>{const d=await db();return new Promise((resolve,reject)=>{const r=d.transaction("outbox").objectStore("outbox").getAll();r.onsuccess=()=>{d.close();resolve((r.result as PendingOrder[]).filter(x=>x.staffId===staffId))};r.onerror=()=>{d.close();reject(r.error)}})}
export async function savePending(order:PendingOrder){const d=await db();return new Promise<void>((resolve,reject)=>{const tx=d.transaction("outbox","readwrite");tx.objectStore("outbox").put({...order,body:stationOrderBody(order.body)});tx.oncomplete=()=>{d.close();resolve()};tx.onerror=()=>{d.close();reject(tx.error)}})}
export async function acknowledgePending(id:string){const d=await db();return new Promise<void>((resolve,reject)=>{const tx=d.transaction("outbox","readwrite");tx.objectStore("outbox").delete(id);tx.oncomplete=()=>{d.close();resolve()};tx.onerror=()=>{d.close();reject(tx.error)}})}
