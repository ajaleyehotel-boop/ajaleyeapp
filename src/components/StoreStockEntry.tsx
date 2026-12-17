"use client";

import {useEffect,useRef,useState,type FormEvent} from "react";
import {PagedEntries} from "./PagedEntries";
import {DeleteStockItem} from "./DeleteStockItem";
import {useRouter} from "next/navigation";
import {ingredientSkuPrefix,kitchenUnits} from "@/lib/stock-units";
import styles from "./ProductPriceManager.module.css";

type Product={id:string;name:string;sku:string;category:string;productionClass:"FOOD"|"DRINK"|null;packageSize:number};
type Stock={id:string;product:{name:string};outletId:string;productId:string;quantity:number;unit:string;portionsPerUnit:number|null;alertPercentage:number|null;
  expectedPortions:number;servedPortions:number;portionProductIds:string[];portionAlertSent:boolean};
type StockData={
  outlets:{id:string;name:string;type:string}[];
  products:Product[];
  stock:Stock[];
  movements:{id:string;outletId:string;reference:string;quantity:number;purchaseCostMinor:number|null;countedQuantity:number|null;
    createdAt:string;reason:string|null;editable:boolean;staff:{name:string};inventoryItem:{unit:string;product:{name:string}}}[];
  defects:{id:string;createdAt:string;manager:string;before:string;quantity:string;deducted:string;unit:string;reference:string;reason:string;product:string;store:string}[];
  discrepancies:{id:string;outletId:string;reference:string;status:string;salesQuantity:number;kitchenQuantity:number;product:{name:string}|null}[];
};
const endpoint="/api/management/stock-entry";
const money=(minor:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(minor/100);

async function loadStock():Promise<StockData>{
  const response=await fetch(endpoint,{cache:"no-store"});
  if(!response.ok)throw new Error("Couldn’t load the stock register.");
  return response.json();
}

function UnitFields({current}:{current?:string}){
  const isPreset=kitchenUnits.some(unit=>unit===current);
  const [choice,setChoice]=useState(current?(isPreset?current:"custom"):"kg");
  return <>
    <label>Stock unit<select name={choice==="custom"?undefined:"unit"} value={choice} onChange={event=>setChoice(event.target.value)}>
      {kitchenUnits.map(unit=><option key={unit}>{unit}</option>)}
      <option value="custom">Custom unit…</option>
    </select></label>
    {choice==="custom"&&<label>Custom unit name<input name="unit" maxLength={30} required defaultValue={isPreset?undefined:current}/></label>}
    {current&&<label>New units per 1 {current}
      <input name="factor" inputMode="decimal" required placeholder="Enter 1 if the quantity stays the same"/>
      <small>For example, enter 1000 to change kilograms to grams.</small>
    </label>}
  </>;
}

function YieldFields({stock,menu}:{stock:Stock;menu:Product[]}){
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState(()=>stock.portionProductIds.filter(id=>menu.some(item=>item.id===id)));
  const selectedIds=new Set(selected);
  const matching=menu.filter(item=>item.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <label>Ingredient quantity ({stock.unit})<input name="baseQuantity" type="number" min="0.001" max="100000" step="0.001" required
      defaultValue={stock.portionsPerUnit?undefined:1} placeholder={stock.portionsPerUnit?"Enter quantity for the revised yield":undefined}/></label>
    <label>Expected portions from that quantity<input name="portions" type="number" min="1" max="100000" step="1" required/></label>
    <label>Alert at (%)<input name="alertPercentage" type="number" min="1" max="100" step="1" defaultValue={stock.alertPercentage??60} required/></label>
    <div className={styles.toolbar}><label>Find prepared menu items<input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search meals, e.g. Semo"/></label>
      <button type="button" disabled={!query.trim()||!matching.length} onClick={()=>setSelected(ids=>[...new Set([...ids,...matching.map(item=>item.id)])])}>Select all matches</button>
    </div>
    <fieldset className={styles.portionItems}><legend>Prepared menu items ({selected.length} selected)</legend>
      {matching.map(item=><label key={item.id}>
        <input type="checkbox" checked={selectedIds.has(item.id)} onChange={event=>{
          const checked=event.target.checked;
          setSelected(ids=>checked?[...ids,item.id]:ids.filter(id=>id!==item.id));
        }}/>
        {item.name} · {item.category}
      </label>)}
    </fieldset>
    {selected.map(id=><input key={id} type="hidden" name="portionProductIds" value={id}/>)}
    <small>One serving of each linked menu item counts as one portion. Keep the soup and protein variants together by selecting all matching meals.</small>
  </>;
}

export function StoreStockEntry({ canRecordDefects = false }: { canRecordDefects?: boolean }){
  const router=useRouter();
  const [data,setData]=useState<StockData|null>(null);
  const [outletId,setOutletId]=useState("");
  const [productId,setProductId]=useState("");
  const [removeStockId,setRemoveStockId]=useState("");
  const [addProductId,setAddProductId]=useState("");
  const [direction,setDirection]=useState("PURCHASE");
  const [settings,setSettings]=useState<"add"|"yield"|"unit"|null>(null);
  const [settingsRevision,setSettingsRevision]=useState(0);
  const [requestId,setRequestId]=useState("");
  const [busy,setBusy]=useState(false);
  const [correction,setCorrection]=useState<{id:string;mode:"edit"|"delete"}|null>(null);
  const [correctionMessage,setCorrectionMessage]=useState("");
  const [message,setMessage]=useState("");
  const pending=useRef<object|null>(null);
  const outlet=data?.outlets.find(item=>item.id===outletId);
  const kitchen=outlet?.type==="RESTAURANT";
  const bar=outlet?.type==="BAR";
  const products=data?.products.filter(item=>bar ? item.productionClass==="DRINK"
    : kitchen ? item.sku.startsWith(ingredientSkuPrefix) && (data?.stock.some(row=>row.outletId===outletId&&row.productId===item.id)??false)
    : !item.sku.startsWith(ingredientSkuPrefix)&&(outlet?.type==="HOTEL"||!item.sku.startsWith("LODGING-")))??[];
  const entryProducts=direction==="DEFECT"?products.filter(item=>data?.stock.some(row=>row.outletId===outletId&&row.productId===item.id&&row.quantity>0)):products;
  const product=products.find(item=>item.id===productId);
  const stock=data?.stock.filter(item=>item.outletId===outletId)??[];
  const addableProducts=products.filter(item=>!stock.some(row=>row.productId===item.id));
  const stockToRemove=stock.find(item=>item.id===removeStockId);
  const selectedStock=stock.find(item=>item.productId===productId);
  const history=data?.movements??[];
  const correctedPurchase=history.find(item=>item.id===correction?.id);
  const discrepancies=data?.discrepancies.filter(item=>item.outletId===outletId)??[];
  const quantityLabel=direction==="DEFECT"?selectedStock?.unit??"stock units":direction==="PURCHASE"&&bar?"Cartons":bar?"Bottles / cans":selectedStock?.unit??"units";

  useEffect(()=>{
    let active=true;
    void loadStock().then(result=>{
      if(active){setData(result);setOutletId(result.outlets.find(item=>item.type==="RESTAURANT")?.id??result.outlets[0]?.id??"");}
    }).catch(()=>{if(active)setMessage("Couldn’t load the stock register. Refresh to try again.");});
    return ()=>{active=false;};
  },[]);

  useEffect(()=>{
    function chooseDrink(event:Event){
      if(!data||busy||requestId)return;
      const drinkId=(event as CustomEvent<string>).detail;
      const sharedBar=data.outlets.find(item=>item.type==="BAR");
      if(!sharedBar||!data.products.some(item=>item.id===drinkId&&item.productionClass==="DRINK"))return;
      setOutletId(sharedBar.id);
      setProductId(drinkId);
      setDirection("PURCHASE");
      setSettings(null);
      setRemoveStockId("");
      setAddProductId("");
    }
    function editUnit(event:Event){
      if(!data||busy||requestId)return;
      const item=data.stock.find(row=>row.id===(event as CustomEvent<string>).detail);
      if(!item||!data.outlets.some(store=>store.id===item.outletId&&store.type==="RESTAURANT")
        ||!data.products.some(product=>product.id===item.productId&&product.sku.startsWith(ingredientSkuPrefix)))return;
      setOutletId(item.outletId);
      setProductId(item.productId);
      setSettings("unit");
      requestAnimationFrame(()=>document.getElementById("ingredient-settings")?.scrollIntoView({block:"nearest"}));
    }
    window.addEventListener("restock-drink",chooseDrink);
    window.addEventListener("edit-stock-unit",editUnit);
    return ()=>{
      window.removeEventListener("restock-drink",chooseDrink);
      window.removeEventListener("edit-stock-unit",editUnit);
    };
  },[data,busy,requestId]);

  async function refresh(success:string){
    setMessage(success);
    router.refresh();
    window.dispatchEvent(new Event("store-stock-updated"));
    try{setData(await loadStock());}
    catch{setMessage(success+" Refresh the page to see the updated stock.");}
  }

  async function correctPurchase(event:FormEvent<HTMLFormElement>, item:StockData["movements"][number]){
    event.preventDefault();
    if(busy||!correction||item.purchaseCostMinor===null)return;
    const fields=new FormData(event.currentTarget);
    const replacement=correction.mode==="edit"?{
      quantity:Number(fields.get("quantity")),cost:Math.round(Number(fields.get("cost"))*100),reason:fields.get("reason"),
    }:undefined;
    setBusy(true);
    setCorrectionMessage("");
    try{
      const response=await fetch(endpoint,{
        method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:item.id,expected:{quantity:item.quantity,cost:item.purchaseCostMinor,reason:item.reason},
          correctionReason:fields.get("correctionReason"),replacement}),
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error);
      setCorrection(null);
      await refresh(replacement?"Purchase updated.":"Purchase deleted and recorded in the audit trail.");
    }catch(error){
      setCorrectionMessage(error instanceof Error?error.message:"Could not save the correction.");
    }finally{setBusy(false);}
  }

  async function registerStoreItem(){
    if(busy||!outlet||!addableProducts.some(item=>item.id===addProductId))return;
    setBusy(true);
    try{
      const response=await fetch(endpoint,{method:"PUT",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"REGISTER_STORE_ITEM",outletId,productId:addProductId})});
      if(!response.ok)throw new Error("Could not add this item to the selected store.");
      setAddProductId("");
      await refresh("Stock item added.");
    }catch(error){
      setMessage(error instanceof Error?error.message:"Could not add the stock item.");
    }finally{setBusy(false);}
  }

  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=event.currentTarget;
    const fields=Object.fromEntries(new FormData(form));
    const requestKey=requestId||crypto.randomUUID();
    const entry=pending.current??{...fields,outletId,productId,direction,quantity:Number(fields.quantity),requestId:requestKey,
      ...(direction==="PURCHASE"?{purchaseCostMinor:Math.round(Number(fields.purchaseCost)*100)}:{}),
      ...(direction==="DEFECT"?{expectedUnit:selectedStock?.unit}:{})};
    pending.current=entry;
    setRequestId(requestKey);
    setBusy(true);
    setMessage("");
    try{
      const response=await fetch(endpoint,{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(entry),
      });
      const result=await response.json();
      if(!response.ok){
        if(response.status<500){pending.current=null;setRequestId("");}
        setMessage(result.error);
        return;
      }
      pending.current=null;
      setRequestId("");
      form.reset();
      await refresh(result.discrepancy
        ? "Stock count saved. Early stockout flagged for investigation."
        : `${direction==="DEFECT"?"Defective stock recorded and deducted":"Stock entry saved"} · ${result.reference}`);
    }catch{
      setMessage("Couldn’t confirm the entry. Retry the same entry to avoid a duplicate.");
    }finally{setBusy(false);}
  }

  async function saveSettings(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    const entry=settings==="add"
      ? {action:"ADD_INGREDIENT",outletId,name:fields.get("name"),unit:fields.get("unit")}
      : settings==="unit"
        ? {action:"EDIT_UNIT",outletId,productId,expectedUnit:selectedStock?.unit,unit:fields.get("unit"),factor:fields.get("factor")}
        : {action:"SET_YIELD",outletId,productId,baseQuantity:Number(fields.get("baseQuantity")),
        portions:Number(fields.get("portions")),alertPercentage:Number(fields.get("alertPercentage")),
        portionProductIds:fields.getAll("portionProductIds")};
    setBusy(true);
    setMessage("");
    try{
      const response=await fetch(endpoint,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(entry)});
      const result=await response.json();
      if(!response.ok){setMessage(result.error);return;}
      setSettings(null);
      setSettingsRevision(revision=>revision+1);
      await refresh(settings==="add"?"Ingredient added.":settings==="unit"?"Stock unit updated.":"Ingredient yield and alert saved.");
    }catch{
      setMessage("Couldn’t save the ingredient settings.");
    }finally{setBusy(false);}
  }

  return <section id="store-stock-register" className={`stock-panel ${styles.catalogue}`}>
    <h2>Store Stock Register</h2>
    <a href="#stock-purchase-history">Edit or delete a stock purchase</a>{" · "}
    <a href="#defective-stock">Defective stock history</a>
    {canRecordDefects && <div className={styles.toolbar}><button type="button" disabled={busy||!!requestId||!outlet}
      onClick={()=>{
        setDirection("DEFECT");setProductId("");setSettings(null);
        requestAnimationFrame(()=>document.getElementById("store-stock-form")?.scrollIntoView({block:"nearest"}));
      }}>Record defective stock</button></div>}
    <p>Record purchases and actual counts by store. Bar Services includes all bar stock locations.</p>
    {data&&<div className={styles.toolbar}>
      <label>Store <select value={outletId} disabled={busy||!!requestId} onChange={event=>{
        setOutletId(event.target.value);setProductId("");setRemoveStockId("");setAddProductId("");setSettings(null);
      }}>
        {data.outlets.map(item=><option key={item.id} value={item.id}>{item.type==="BAR"?"Bar Services":item.type==="HOTEL"?"Lodging store":item.type==="RESTAURANT"?"Kitchen store":item.name}</option>)}
      </select></label>
    </div>}
    {outlet&&<div className={styles.storeItemControls}>
      <div>
        {kitchen?<button type="button" disabled={busy||!!requestId} onClick={()=>setSettings("add")}>Add new stock item</button>:<>
          <label>Add new stock item
            <select value={addProductId} disabled={busy||!!requestId||!addableProducts.length} onChange={event=>setAddProductId(event.target.value)}>
              <option value="">{addableProducts.length?"Choose an item to add":"No additional catalogue items"}</option>
              {addableProducts.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <button type="button" disabled={busy||!!requestId||!addProductId} onClick={()=>void registerStoreItem()}>Add to stock</button>
        </>}
      </div>
      <div>
      <label>Delete registered item
        <select value={removeStockId} disabled={busy||!!requestId||!stock.length} onChange={event=>setRemoveStockId(event.target.value)}>
          <option value="">{stock.length?"Choose an item to delete":"No registered items in this store"}</option>
          {[...stock].sort((a,b)=>a.product.name.localeCompare(b.product.name)).map(item=>
            <option key={item.id} value={item.id}>{item.product.name} · {item.quantity} {item.unit}</option>)}
        </select>
      </label>
      {stockToRemove&&<DeleteStockItem key={stockToRemove.id} id={stockToRemove.id} name={stockToRemove.product.name}
        label={kitchen?"Delete ingredient":"Delete stock item"} onDeleted={()=>{
          setRemoveStockId("");
          if(productId===stockToRemove.productId){setProductId("");setSettings(null);}
          void refresh(kitchen?"Ingredient deleted.":"Stock item deleted.");
        }}/>}
      </div>
    </div>}
    {outlet&&<form id="store-stock-form" key={`${outletId}:${productId}`} className={styles.editor} onSubmit={save}>
      <label>{kitchen?"Ingredient":"Product"}<select value={productId} required disabled={busy||!!requestId} onChange={event=>{
        setProductId(event.target.value);setSettings(null);
      }}>
        <option value="" disabled>Choose an item</option>
        {entryProducts.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select>{bar&&product&&<small>{selectedStock
        ? `${selectedStock.quantity>0?"In stock":"Out of stock"} · ${selectedStock.quantity} bottles / cans`
        : "Stock not recorded"}</small>}</label>
      <label>Entry type<select value={direction} disabled={busy||!!requestId} onChange={event=>{setDirection(event.target.value);if(event.target.value==="DEFECT"&&!selectedStock?.quantity)setProductId("");}}>
        <option value="PURCHASE">Record purchase</option><option value="COUNT">Record actual count</option>
        {canRecordDefects&&<option value="DEFECT">Record defective stock</option>}<option value="IN">Other stock in</option><option value="OUT">Other stock out</option>
      </select></label>
      <label>{direction==="COUNT"?"Actual stock":direction==="DEFECT"?"Defective quantity":"Quantity"} ({quantityLabel})<input key={direction} name="quantity" type="number"
        min={direction==="COUNT"?0:kitchen?0.001:1} max={direction==="DEFECT"?Math.min(selectedStock?.quantity??0,100000):100000} step={kitchen?0.001:1} required disabled={busy||!!requestId}/>
        {direction==="DEFECT"&&selectedStock&&<small>{selectedStock.quantity} {selectedStock.unit} currently on hand</small>}
        {bar&&product&&direction==="PURCHASE"&&<small>{product.packageSize} bottles or cans per carton.</small>}
      </label>
      {direction==="PURCHASE"&&<label>Total purchase cost (₦)<input name="purchaseCost" type="number" min="0" max="100000000" step="0.01" required disabled={busy||!!requestId}/></label>}
      <label>{direction==="PURCHASE"?"Supplier or purchase reference":direction==="DEFECT"?"Defect or damage reason":"Reason"}<input name="reason" minLength={2} maxLength={160} required disabled={busy||!!requestId}/></label>
      <div className={styles.toolbar}><button disabled={busy}>{busy?"Saving…":requestId?"Retry stock entry":direction==="DEFECT"?"Save and deduct defective stock":"Save stock entry"}</button>
        {kitchen&&selectedStock&&<button type="button" disabled={busy||!!requestId} onClick={()=>setSettings("unit")}>Edit stock unit</button>}
        {kitchen&&selectedStock&&<button type="button" disabled={busy||!!requestId} onClick={()=>setSettings("yield")}>Set yield and alert</button>}
      </div>
    </form>}
    {settings&&<form id="ingredient-settings" key={`${settings}:${productId}:${settingsRevision}`} className={styles.editor} onSubmit={saveSettings}>
      <h3>{settings==="add"?"Add kitchen ingredient":settings==="unit"?`Edit stock unit for ${product?.name}`:`Yield and alert for ${product?.name}`}</h3>
      {settings==="add"?<>
        <label>Ingredient name<input name="name" minLength={2} maxLength={120} required/></label>
        <UnitFields/>
      </>:settings==="unit"?<UnitFields current={selectedStock?.unit}/>:selectedStock&&<>
        {selectedStock.portionsPerUnit!==null&&<p>Current yield {selectedStock.portionsPerUnit} portions per {selectedStock.unit}. A new yield or different linked meals starts a new run from stock on hand.</p>}
        <YieldFields stock={selectedStock} menu={data?.products.filter(item=>item.productionClass==="FOOD")??[]}/>
      </>}
      <div className={styles.toolbar}><button disabled={busy}>Save settings</button><button type="button" disabled={busy} onClick={()=>setSettings(null)}>Cancel</button></div>
    </form>}
    {stock.length>0&&<details open={kitchen||undefined}><summary>Current balances ({stock.length})</summary>
      <PagedEntries key={outletId} label="Current balances pages"
        headings={["Product","On hand","Unit",...(kitchen?["Served / expected","Alert"]:[]),"Actions"]}
        entries={stock.map(item=><tr key={item.productId}><td>{item.product.name}</td><td>{item.quantity}</td><td>{item.unit}</td>
          {kitchen&&<><td>{item.portionsPerUnit===null?"—":`${item.servedPortions} / ${item.expectedPortions}`}</td>
            <td>{item.alertPercentage!==null?`${item.alertPercentage}%${item.portionAlertSent?" · Reached":""}`:"—"}</td></>}
          <td><div className={styles.toolbar}>{kitchen&&<button type="button" disabled={busy||!!requestId} onClick={()=>{
            setProductId(item.productId);
            setSettings("unit");
            requestAnimationFrame(()=>document.getElementById("ingredient-settings")?.scrollIntoView({block:"nearest"}));
          }}>Edit unit</button>}<DeleteStockItem id={item.id} name={item.product.name} onDeleted={()=>void refresh("Stock item deleted.")}/></div></td>
        </tr>)}
      />
    </details>}
    <section id="defective-stock" className={styles.purchaseHistory}>
      <h3>Defective stock history</h3>
      {data?.defects?.length ? <PagedEntries label="Defective stock pages"
        headings={["Date & time (WAT)","Store","Product","Deducted","Before","After","Reason","Recorded by","Reference"]}
        entries={data.defects.map(entry=><tr key={entry.id}>
          <td>{new Date(entry.createdAt).toLocaleString("en-GB",{timeZone:"Africa/Lagos"})}</td>
          <td>{entry.store}</td><td>{entry.product}</td><td>{entry.deducted} {entry.unit}</td>
          <td>{entry.before} {entry.unit}</td><td>{entry.quantity} {entry.unit}</td>
          <td>{entry.reason}</td><td>{entry.manager}</td><td>{entry.reference}</td>
        </tr>)}/> : <p>No defective stock entries recorded.</p>}
    </section>
    <section id="stock-purchase-history" className={styles.purchaseHistory}>
      <h3>Recent purchases and counts</h3>
    {correction&&correctedPurchase&&<form className={styles.editor} key={correction.id+correction.mode} onSubmit={event=>void correctPurchase(event,correctedPurchase)}>
        <h3>{correction.mode==="edit"?"Edit purchase":"Delete purchase"} · {correctedPurchase.inventoryItem.product.name}</h3>
        {correction.mode==="edit"&&<>
          <label>Quantity ({correctedPurchase.inventoryItem.unit})<input autoFocus name="quantity" type="number" min="0.001" step="0.001" required defaultValue={correctedPurchase.quantity}/></label>
          <label>Total cost (₦)<input name="cost" type="number" min="0" step="0.01" required defaultValue={(correctedPurchase.purchaseCostMinor??0)/100}/></label>
          <label>Purchase note<input name="reason" required minLength={2} maxLength={240} defaultValue={correctedPurchase.reason??""}/></label>
        </>}
        {correction.mode==="delete"&&<p>Remove {correctedPurchase.quantity} {correctedPurchase.inventoryItem.unit} from stock and record the deletion in the audit trail.</p>}
        <label>Reason for correction<input autoFocus={correction.mode==="delete"} name="correctionReason" minLength={2} maxLength={160} required/></label>
        <div className={styles.toolbar}>
          <button disabled={busy}>{correction.mode==="edit"?"Save changes":"Confirm deletion"}</button>
          <button type="button" disabled={busy} onClick={()=>setCorrection(null)}>Cancel</button>
        </div>
        {correctionMessage&&<p role="alert">{correctionMessage}</p>}
      </form>}
    {history.length>0?<div className="table-scroll">
      <table><thead><tr>{["Product","Actions","Store","Date","Entry","Quantity","Purchase cost","Reference / reason","Recorded by"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{history.map(item=><tr key={item.id}>
          <td>{item.inventoryItem.product.name}</td><td>{item.editable&&<div className={styles.toolbar}>
            <button type="button" disabled={busy} onClick={()=>{setCorrection({id:item.id,mode:"edit"});setCorrectionMessage("");}}>Edit</button>
            <button type="button" disabled={busy} onClick={()=>{setCorrection({id:item.id,mode:"delete"});setCorrectionMessage("");}}>Delete</button>
          </div>}</td>
          <td>{data?.outlets.find(store=>store.id===item.outletId)?.name}</td>
          <td>{new Date(item.createdAt).toLocaleDateString("en-GB",{day:"2-digit",month:"2-digit",year:"numeric",timeZone:"Africa/Lagos"})}</td>
          <td>{item.countedQuantity===null?"Purchase":"Actual count"}</td>
          <td>{item.countedQuantity??item.quantity} {item.inventoryItem.unit}</td>
          <td>{item.purchaseCostMinor===null?"—":money(item.purchaseCostMinor)}</td>
          <td>{item.reference}<small>{item.reason}</small></td><td>{item.staff.name}</td></tr>)}</tbody>
      </table></div>
     : <p>{data?"No purchases or counts recorded yet.":"Stock history will appear when the register loads."}</p>}
    </section>
    {discrepancies.length>0&&<details open><summary>Ingredient stock discrepancies ({discrepancies.length})</summary>
      <ul>{discrepancies.map(item=><li key={item.id}>{item.product?.name} · Stock ran out at {item.kitchenQuantity} of {item.salesQuantity} expected portions · {item.reference} · {item.status.replaceAll("_"," ").toLowerCase()}</li>)}</ul>
    </details>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
