"use client";
import { serviceLocationLabel } from "@/lib/service-location-label";
import {useEffect,useMemo,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {Check,ChefHat,LockKeyhole,Minus,Plus,Search,Send,Trash2} from "lucide-react";
import {defaultPaymentPoint,isDrinkItem} from "@/lib/staff-rules";
import type {StaffContext} from "@/lib/staff-access";
import {acknowledgePending,pendingOrders,savePending,type PendingOrder} from "@/lib/staff-outbox";
import {Empty,Panel,imageFor,money} from "@/components/StaffRedesignUI";
import {MenuMealChoices} from "@/components/MenuMealChoices";
import {MenuQuantity} from "@/components/MenuQuantity";
import {extraProteinPageSize,groupGuestMenu,isExtraProteinCategory} from "@/lib/guest-menu";
import mealStyles from "./StaffMealChoices.module.css";

type Product={id:string;name:string;category:string;priceMinor:number;productionClass?:"FOOD"|"DRINK"|null};
type Props={context:StaffContext;products:Product[];rooms:{id:string;reservationId:string|null;number:string;roomType:string;guest:string|null}[]};
type Line={productId:string;quantity:number;destination:"KITCHEN"|"INDOOR_BAR"|"LOUNGE"};

export function StaffNewOrderRedesign({context,products,rooms,tables=[]}:Props & {tables?:{id:string;name:string}[]}){
 const router=useRouter();
 const[draftId,setDraftId]=useState(""),[staffId,setStaffId]=useState(""),[pin,setPin]=useState(""),[token,setToken]=useState("");
 const[operator,setOperator]=useState<{id:string;name:string;staffId:string;shiftId:string}|null>(null),[expiresAt,setExpiresAt]=useState(0),[device,setDevice]=useState("");
 const[location,setLocation]=useState(["IBR-01","LNG-01"].includes(context.user.staffId??"")?"INDOOR_BAR":"WALK_IN"),[reference,setReference]=useState(""),[category,setCategory]=useState("FOOD"),[foodCategory,setFoodCategory]=useState(""),[search,setSearch]=useState("");
 const[lines,setLines]=useState<Line[]>([]),[notes,setNotes]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[pending,setPending]=useState<PendingOrder[]>([]),[draftReady,setDraftReady]=useState(false);
 const draftKey=`ajaleye-draft-${context.user.id}`,point=defaultPaymentPoint(location);
 const savedDraft=pending.find(record=>record.id===draftId);
 const activeDraft=useRef("");
 const submissionInProgress=useRef(false);
 const menuTouch=useRef<{x:number;y:number}|null>(null);
 const [menuPage,setMenuPage]=useState(0);
 const foodCategories=useMemo(()=>Array.from(new Set(products.filter(product=>!isDrinkItem(product)).map(product=>product.category))).sort((a,b)=>a.localeCompare(b)),[products]);
 const menuProducts=products.filter(product=>category==="FOOD"
  ? !isDrinkItem(product)&&(!foodCategory||product.category===foodCategory)
  : isDrinkItem(product));
 const searchWords=search.trim().toLowerCase().split(/\s+/);
 const matchesSearch=(name:string)=>searchWords.every(word=>name.toLowerCase().includes(word));
 const filtered=menuProducts.filter(product=>matchesSearch(product.name));
 const menuCards=groupGuestMenu(menuProducts.map(product=>({
  ...product,productionClass:category==="FOOD"?"FOOD":"DRINK",
 }))).flatMap(card=>{
  const matches=card.choices.filter(({product})=>matchesSearch(product.name));
  if(!matches.length)return [];
  return [{...card,choices:[...matches,...card.choices.filter(({product})=>!matchesSearch(product.name))]}];
 });
 const pageSize=category==="FOOD"&&isExtraProteinCategory(foodCategory)?extraProteinPageSize:6;
 const pageCount=Math.max(1,Math.ceil(menuCards.length/pageSize));
 const currentPage=Math.min(menuPage,pageCount-1);
 const visibleMenu=menuCards.slice(currentPage*pageSize,(currentPage+1)*pageSize);
 function turnPage(direction:number){setMenuPage(Math.max(0,Math.min(pageCount-1,currentPage+direction)))}
 const total=lines.reduce((sum,line)=>sum+(products.find(product=>product.id===line.productId)?.priceMinor??0)*line.quantity,0);
 const cannotSubmit = !operator || !token ? "Verify your staff ID and PIN before submitting."
  : savedDraft && savedDraft.body.operatorId!==operator.id ? "The employee who started this order must verify to retry it."
  : !lines.length ? "Add at least one item."
  : location==="ROOM" && !rooms.some(room=>room.reservationId===reference) ? "Select a checked-in room."
  : "";

 function clearOrderVerification(){setToken("");setOperator(null);setExpiresAt(0);setPin("")}
 function add(product:Product,quantity=1){
  if(!token||!operator||expiresAt<=Date.now())return;
  const destination:Line["destination"]=isDrinkItem(product)?"INDOOR_BAR":"KITCHEN";
  setLines(current=>current.some(line=>line.productId===product.id)
   ?current.map(line=>line.productId===product.id?{...line,quantity:Math.min(99,line.quantity+quantity)}:line)
   :[...current,{productId:product.id,quantity,destination}]);
 }

 useEffect(()=>{let active=true;queueMicrotask(()=>{if(!active)return;const id=localStorage.getItem("ajaleye-device")??crypto.randomUUID();localStorage.setItem("ajaleye-device",id);setDevice(id);setDraftId(crypto.randomUUID());void pendingOrders(context.user.id).then(records=>{if(active)setPending(records)}).catch(()=>{if(active)setMessage("Local storage is unavailable. Keep this page open until the server confirms your order.")});try{const raw=localStorage.getItem(draftKey);if(raw){const draft=JSON.parse(raw);setDraftId(draft.id??crypto.randomUUID());setLines(draft.lines??[]);setNotes(draft.notes??"");setLocation(draft.location==="LOUNGE"?"INDOOR_BAR":draft.location==="HALL"?"WALK_IN":draft.location??"WALK_IN");setReference(draft.location==="HALL"?"":draft.reference??"")}}catch{setMessage("A saved draft could not be read. Contact your manager before clearing device data.")}setDraftReady(true)});return()=>{active=false}},[context.user.id,draftKey]);
 useEffect(()=>{if(draftReady){activeDraft.current=draftId;localStorage.setItem(draftKey,JSON.stringify({id:draftId,lines,notes,location,reference}));}},[lines,notes,location,reference,draftKey,draftReady,draftId]);
 useEffect(()=>{const sync=()=>{void pendingOrders(context.user.id).then(async records=>{for(const record of records){if(record.id===activeDraft.current||record.error)continue;try{await transmit(record)}catch{continue}}}).catch(()=>{})};window.addEventListener("online",sync);window.addEventListener("ajaleye-connectivity-restored",sync);return()=>{window.removeEventListener("online",sync);window.removeEventListener("ajaleye-connectivity-restored",sync)}},[context.user.id]);
 useEffect(()=>{if(!token)return;const timer=setTimeout(clearOrderVerification,Math.max(0,expiresAt-Date.now()));return()=>clearTimeout(timer)},[token,expiresAt]);

 async function verify(event:React.FormEvent){event.preventDefault();setBusy(true);setMessage("");try{const response=await fetch("/api/staff/verification",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({staffId,pin,deviceId:device,purpose:"ORDER"})});const data=await response.json();if(!response.ok)throw Error(data.error);setToken(data.token);setOperator(data.staff);setExpiresAt(data.expiresAt);setStaffId("");setPin("")}catch(error){clearOrderVerification();setMessage(error instanceof Error?error.message:"Verification unavailable")}finally{setBusy(false)}}
 async function transmit(record:PendingOrder){
  const response=await fetch("/api/staff/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(record.body)});
  const data=await response.json();
  if(!response.ok){
   const error=data.error||"The order could not be submitted.";
   await savePending({...record,error}).catch(()=>undefined);
   setPending(current=>current.map(item=>item.id===record.id?{...item,error}:item));
   throw Error(error);
  }
  await acknowledgePending(record.id);
  setPending(await pendingOrders(context.user.id));
  return data;
 }

 async function submit(){
  if(cannotSubmit||!operator||expiresAt<=Date.now()||!draftId||submissionInProgress.current)return;
  submissionInProgress.current=true;
  setBusy(true);setMessage("");
  const id=draftId;
  const createdAt=savedDraft?.createdAt??new Date().toISOString();
  const record:PendingOrder={id,staffId:context.user.id,createdAt,body:{
   operatorId:operator.id,idempotencyKey:id,verificationToken:token,shiftId:operator.shiftId,
   occurredAt:savedDraft?.body.occurredAt??createdAt,deviceId:device,serviceLocation:location,
   ...(location==="ROOM"?{reservationId:reference}:location==="INDOOR_BAR"&&reference?{tableId:reference}:{}),
   specialRequests:notes,intendedPaymentPoint:point,items:lines,
  }};
  try{
   await savePending(record);
   setPending(await pendingOrders(context.user.id));
   if(navigator.onLine){
    const data=await transmit(record);
    setMessage(data.alreadySaved?`${data.reference} was already saved. The retry created no second order and did not change the saved order.`:`${data.reference} saved. Verify again for the next order.`);
   }else setMessage("Order saved on this device for sync when the connection returns.");
   setLines([]);setNotes("");setDraftId(crypto.randomUUID());router.refresh();
  }catch(error){
   setMessage(error instanceof Error?error.message:"Submission failed. Check the order and try again.");
  }finally{
   clearOrderVerification();setBusy(false);submissionInProgress.current=false;
  }
 }

 async function retry(record:PendingOrder){
  if(record.id===draftId){await submit();return}
  if(submissionInProgress.current)return;
  if(token&&operator&&operator.id!==record.body.operatorId){setMessage("The employee who started this order must verify to retry it.");return}
  submissionInProgress.current=true;
  setBusy(true);setMessage("");
  try{
   const body=token&&operator?{...record.body,verificationToken:token,shiftId:operator.shiftId}:record.body;
   const result=await transmit({...record,body});
   setMessage(result.alreadySaved?`${result.reference} was already saved.`:`${result.reference} synchronized.`);
   clearOrderVerification();router.refresh();
  }catch(error){setMessage(error instanceof Error?error.message:"Connection unavailable")}
  finally{setBusy(false);submissionInProgress.current=false;}
 }

 return <>
  <div className="r7-order-title"><div><h2>New Order</h2><p>Create a new order for guest service. Verify your staff ID to continue.</p></div><span><b>1</b> Verify Staff <i>—</i> <b>2</b> Add Items <i>—</i> <b>3</b> Review &amp; Submit</span></div>
  {token&&operator?<div className="r7-verified"><Check/><span>Verified — {operator.name}<small>{operator.staffId} · This order only</small></span><button onClick={clearOrderVerification}>Lock</button></div>:<form className="r7-verification" onSubmit={verify}><LockKeyhole/><div><h3>Verify Staff Identity</h3><p>Enter your staff ID and four-digit PIN for every new order. Verification is cleared immediately after submission.</p></div><input required aria-label="Staff ID" autoComplete="off" placeholder="Staff ID" value={staffId} onChange={event=>setStaffId(event.target.value.toUpperCase())}/><input required type="password" inputMode="numeric" pattern="[0-9]{4}" minLength={4} maxLength={4} aria-label="Four-digit staff PIN" autoComplete="off" placeholder="4-digit PIN" value={pin} onChange={event=>setPin(event.target.value.replace(/\D/g,"").slice(0,4))}/><button className="r7-gold" disabled={busy}>Verify Staff</button></form>}
  {message&&<p role="status" className="r7-notice">{message}</p>}
  {pending.length>0&&<Panel title={`Sync Required — ${pending.length} pending`}>{pending.map(record=><div className="r7-pending" key={record.id}><span>Saved {new Date(record.createdAt).toLocaleString("en-GB",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos"})} · {record.id.slice(0,8)}</span>{record.error && <small>{record.error}</small>}<button disabled={busy||(record.id===draftId&&Boolean(cannotSubmit))} onClick={()=>void retry(record)}>{record.id===draftId?"Retry current order":"Retry / Sync"}</button></div>)}<small>Verify as the original employee to retry. You can correct the current draft and submit it again without creating a duplicate.</small></Panel>}
  <fieldset disabled={!token||!operator||busy} aria-label="Order form — staff verification required" className="r7-order-fieldset">
   <div className="r7-location-tabs"><h3>Order Location</h3>{[["ROOM","Room"],["INDOOR_BAR","Bar Services"],["WALK_IN","Walk-in / Takeaway"]].map(([id,label])=><button type="button" key={id} onClick={()=>{setLocation(id);setReference("")}} className={location===id?"active":""}>{label}</button>)}</div>
   <div className="r7-location-context"><label>{location==="ROOM"?"In-house room":location==="WALK_IN"?"Walk-in / Takeaway":"Bar Services"}{location==="WALK_IN"||location==="INDOOR_BAR"||location==="LOUNGE"?<p>{location==="WALK_IN"?"No customer contact details required.":"Track this order by its order number."}</p>:<select value={reference} onChange={event=>setReference(event.target.value)}><option value="">Select room</option>{rooms.map(room=><option key={room.id} value={room.reservationId ?? ""} disabled={!room.reservationId}>Room {room.number} · {room.guest ?? "No checked-in guest"}</option>)}</select>}{location==="INDOOR_BAR"&&tables.length>0&&<select aria-label="Bar table" value={reference} onChange={event=>setReference(event.target.value)}><option value="">No table</option>{tables.map(table=><option key={table.id} value={table.id}>{table.name}</option>)}</select>}{location==="ROOM"&&<p>{rooms.some(room=>room.reservationId)?"Select a room with a checked-in guest.":"No guests are checked in. Check the guest in at Reception before placing a room order."}</p>}</label><span>Service Area<strong>{serviceLocationLabel(location)}</strong></span></div>
   <div className="r7-new-order-grid"><section>
    <div className="r7-menu-tabs">{[["FOOD","Food (Kitchen)"],["INDOOR_BAR","Bar Drinks"]].map(([id,label])=><button type="button" className={category===id?"active":""} key={id} onClick={()=>{setCategory(id);setMenuPage(0)}}>{label}</button>)}<label><Search size={16}/><input placeholder="Search menu items…" value={search} onChange={event=>{setSearch(event.target.value);setFoodCategory("");setMenuPage(0);}}/></label></div>
    {category==="FOOD"?<label className="r7-note-label">Food type<select aria-label="Food type" value={foodCategory} onChange={event=>{setFoodCategory(event.target.value);setSearch("");setMenuPage(0);}}><option value="">All food types</option>{foodCategories.map(value=><option value={value} key={value}>{value}</option>)}</select><small>Choose your soup and protein where available. The listed combo price includes the soup.</small></label>:<label className="r7-note-label">Drink menu<select aria-label={`${category==="INDOOR_BAR"?"Indoor Bar":"Lounge"} drink menu`} value="" onChange={event=>{const product=products.find(item=>item.id===event.target.value);if(product)add(product)}}><option value="">Select a drink to add</option>{filtered.map(product=><option value={product.id} key={product.id}>{product.name} — {money(product.priceMinor)}</option>)}</select><small>Selling prices only. Cost prices are restricted to owner and manager.</small></label>}
    <div className="r7-products r7-menu-page" onTouchStart={event=>{const touch=event.touches[0];menuTouch.current=touch?{x:touch.clientX,y:touch.clientY}:null}} onTouchCancel={()=>{menuTouch.current=null}} onTouchEnd={event=>{const start=menuTouch.current;menuTouch.current=null;const end=event.changedTouches[0];if(!start||!end)return;const dx=end.clientX-start.x;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(end.clientY-start.y)*1.4)turnPage(dx<0?1:-1)}}>{visibleMenu.map(card=><MenuMealChoices key={JSON.stringify([card.id,search])} card={card}>{(product,selectors)=><article>{imageFor(product.name)?<img src={imageFor(product.name)!} alt=""/>:<div className="r7-product-placeholder"><ChefHat/></div>}<div><h3>{card.name}</h3><small>{card.category}</small><div className={mealStyles.selectors}>{selectors}</div><strong>{money(product.priceMinor)}</strong><MenuQuantity key={product.id} name={product.name} maximum={99-(lines.find(line=>line.productId===product.id)?.quantity??0)} disabled={!token||!operator} onAdd={count=>add(product,count)}/></div></article>}</MenuMealChoices>)}</div>
    {!filtered.length&&<Empty title="No matching menu items" detail="Try a different search or food type."/>}
    {pageCount>1&&<nav className="r7-menu-pagination" aria-label="Menu pages"><button type="button" disabled={currentPage===0} onClick={()=>turnPage(-1)}>← Previous</button><span role="status">Page {currentPage+1} of {pageCount}</span><button type="button" disabled={currentPage+1===pageCount} onClick={()=>turnPage(1)}>Next →</button></nav>}
    <Panel title="Production Destinations"><div className="r7-production-destinations">{["KITCHEN","INDOOR_BAR"].map(destination=><div key={destination}><ChefHat/><h3>{serviceLocationLabel(destination)}</h3><p>{lines.filter(line=>line.destination===destination).reduce((sum,line)=>sum+line.quantity,0)} items</p>{lines.filter(line=>line.destination===destination).map(line=><small key={line.productId}>{products.find(product=>product.id===line.productId)?.name} × {line.quantity}</small>)}</div>)}</div></Panel>
   </section>
   <Panel title="Order Summary" action={<button type="button" onClick={()=>{if(confirm("Clear this draft's items?"))setLines([])}}><Trash2 size={14}/> Clear All</button>}>
    {lines.length?lines.map(line=>{const product=products.find(item=>item.id===line.productId);return <div className="r7-cart-line" key={line.productId}>{product&&imageFor(product.name)&&<img src={imageFor(product.name)!} alt=""/>}<div><b>{product?.name??"Unavailable product"}</b><small>{money(product?.priceMinor??0)} each</small><small>Send to: {serviceLocationLabel(line.destination)}</small></div><div className="r7-quantity"><button type="button" aria-label="Decrease quantity" onClick={()=>setLines(current=>current.map(item=>item.productId===line.productId?{...item,quantity:Math.max(1,item.quantity-1)}:item))}><Minus size={14}/></button><span>{line.quantity}</span><button type="button" aria-label="Increase quantity" onClick={()=>product&&add(product)}><Plus size={14}/></button></div><strong>{money((product?.priceMinor??0)*line.quantity)}</strong><button type="button" aria-label="Remove item" onClick={()=>setLines(current=>current.filter(item=>item.productId!==line.productId))}>×</button></div>}):<Empty title="Your order is empty" detail="Add items from the menu."/>}
    <label className="r7-note-label">Special Request (Optional)<textarea maxLength={200} value={notes} onChange={event=>setNotes(event.target.value)} placeholder="Preparation instructions…"/></label><p className="r7-total">Subtotal <b>{money(total)}</b></p><p className="r7-total">Total<strong>{money(total)}</strong></p><button type="button" className="r7-gold r7-submit" disabled={!draftReady||busy||Boolean(cannotSubmit)} onClick={()=>void submit()}><Send size={18}/> {busy?"Saving…":savedDraft?"Retry Order":"Submit Order"}</button>{(cannotSubmit||message)&&<p role="status" className="r7-notice">{cannotSubmit||message}</p>}<small>Original staff identity is retained. No payment is collected here.</small>
   </Panel></div>
  </fieldset>
 </>;
}
