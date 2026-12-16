"use client";

import {useEffect,useRef,useState,type FormEvent,type TouchEvent} from "react";
import styles from "./ProductPriceManager.module.css";

type ProductionClass="FOOD"|"DRINK";
type Product={
  id:string;
  name:string;
  sku:string;
  category:string;
  productionClass:ProductionClass|null;
  packageSize:number;
  sellingPriceMinor:number;
  barStock?:{quantity:number;reorderLevel:number;unit?:string}|null;
  barBalances?:{quantity:number;reorderLevel:number;unit:string}[];
};

const endpoint="/api/management/product-prices";
const pageSize=5;
// Stored category names are limited to 100 characters.
const customCategory = "custom:".repeat(15);

function CategoryPicker({label,name,options,current=""}:{
  label:string; name:string; options:string[]; current?:string;
}) {
  const [selection,setSelection]=useState(current);
  return <>
    <label>{label}<select name={selection===customCategory?undefined:name} value={selection} required
      onChange={event=>setSelection(event.target.value)}>
      <option value="" disabled>Choose a category</option>
      {options.map(value=><option key={value} value={value}>{value}</option>)}
      <option value={customCategory}>Custom category…</option>
    </select></label>
    {selection===customCategory&&<label>Custom category name<input name={name} required maxLength={100}/></label>}
  </>;
}

const naira=(minor:number)=>new Intl.NumberFormat("en-NG",{
  style:"currency",currency:"NGN",maximumFractionDigits:2,
}).format(minor/100);

async function catalogueRequest(method:string, details?:object) {
  const response=await fetch(endpoint,{
    method,cache:"no-store",
    ...(details ? {headers:{"Content-Type":"application/json"},body:JSON.stringify(details)} : {}),
  });
  const body=await response.json();
  if(!response.ok)throw new Error(body.error||"The catalogue could not be updated.");
  return body;
}

export function ProductPriceManager(){
  const[products,setProducts]=useState<Product[]>([]);
  const[query,setQuery]=useState("");
  const[category,setCategory]=useState("");
  const[page,setPage]=useState(0);
  const swipeStart=useRef<{x:number;y:number}|null>(null);
  const[editor,setEditor]=useState<Product|"new"|null>(null);
  const[editorType,setEditorType]=useState<ProductionClass|"">("FOOD");
  const[renaming,setRenaming]=useState(false);
  const[categoryType,setCategoryType]=useState<ProductionClass>("FOOD");
  const[message,setMessage]=useState("");
  const[busy,setBusy]=useState(false);
  const[loaded,setLoaded]=useState(false);
  const[stockCurrent,setStockCurrent]=useState(false);
  const[sharedBarConfigured,setSharedBarConfigured]=useState(false);
  const categories=[...new Set(products.map(product=>product.category))].sort((a,b)=>a.localeCompare(b));
  const categoryOptions=[...new Set(products.filter(product=>product.productionClass===categoryType).map(product=>product.category))].sort((a,b)=>a.localeCompare(b));
  const editorCategories=[...new Set(products.filter(product=>product.productionClass===editorType)
    .map(product=>product.category))];
  if(editor && editor!=="new" && !editorCategories.includes(editor.category))editorCategories.push(editor.category);
  editorCategories.sort((a,b)=>a.localeCompare(b));
  const matches=products.filter(product=>(!category||product.category===category)&&
    [product.name,product.sku,product.category,product.productionClass].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>a.category.localeCompare(b.category)||a.name.localeCompare(b.name));
  const pages=Math.max(1,Math.ceil(matches.length/pageSize));
  const currentPage=Math.min(page,pages-1);

  function movePage(direction:number) {
    setPage(Math.max(0,Math.min(pages-1,currentPage+direction)));
  }

  function swipePage(event:TouchEvent) {
    const start=swipeStart.current;
    const end=event.changedTouches[0];
    swipeStart.current=null;
    if(!start||!end)return;
    const dx=end.clientX-start.x;
    const dy=end.clientY-start.y;
    if(Math.abs(dx)>=45&&Math.abs(dx)>1.5*Math.abs(dy))movePage(dx<0?1:-1);
  }
  const editing=editor==="new"?null:editor;

  useEffect(()=>{
    let active=true;
    let request=0;
    async function refreshCatalogue(){
      const current=++request;
      try{
        const body=await catalogueRequest("GET");
        if(active&&current===request){
          setProducts(body.products);
          setSharedBarConfigured(body.sharedBarConfigured);
          setStockCurrent(true);
          setLoaded(true);
        }
      }catch{
        if(active&&current===request)setStockCurrent(false);
      }
    }
    void refreshCatalogue();
    window.addEventListener("store-stock-updated",refreshCatalogue);
    window.addEventListener("focus",refreshCatalogue);
    return ()=>{
      active=false;
      window.removeEventListener("store-stock-updated",refreshCatalogue);
      window.removeEventListener("focus",refreshCatalogue);
    };
  },[]);

  async function mutate(action:()=>Promise<void>) {
    setBusy(true);
    setMessage("");
    try{await action();}
    catch(error){setMessage(error instanceof Error?error.message:"Could not save catalogue changes.");}
    finally{setBusy(false);}
  }

  function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const details={
      name:String(form.get("name")).trim(),
      category:String(form.get("category")).trim(),
      productionClass:(form.get("productionClass")||undefined) as ProductionClass|undefined,
      ...(editorType==="DRINK"?{packageSize:Number(form.get("packageSize"))}:{}),
      sellingPriceMinor:Math.round(Number(form.get("sellingPrice"))*100),
    };
    void mutate(async()=>{
      if(editing){
        await catalogueRequest("PATCH",{...details,productId:editing.id});
        setProducts(rows=>rows.map(row=>row.id===editing.id?{...row,...details,productionClass:details.productionClass??row.productionClass}:row));
      }else{
        const {product}=await catalogueRequest("POST",details);
        setProducts(rows=>[...rows,product]);
      }
      setCategory(details.category);
      setQuery(details.name);
      setPage(0);
      setEditor(null);
      setMessage(editing?"Menu item updated.":"Menu item added.");
    });
  }

  function remove(product:Product){
    if(!window.confirm(`Remove ${product.name} from the staff and guest menus? Existing orders will keep their items and prices.`))return;
    void mutate(async()=>{
      await catalogueRequest("DELETE",{productId:product.id});
      setProducts(rows=>rows.filter(row=>row.id!==product.id));
      if(category===product.category&&!products.some(row=>row.id!==product.id&&row.category===category))setCategory("");
      if(editing?.id===product.id)setEditor(null);
      setMessage(`${product.name} removed from the menus.`);
    });
  }

  function renameCategory(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const from=String(form.get("category"));
    const to=String(form.get("newCategory")).trim();
    if(!window.confirm(`Move all ${categoryType.toLowerCase()} items from ${from} to ${to}?`))return;
    void mutate(async()=>{
      const {count}=await catalogueRequest("PUT",{category:from,newCategory:to,productionClass:categoryType});
      setProducts(rows=>rows.map(row=>row.category===from&&row.productionClass===categoryType?{...row,category:to}:row));
      setCategory(to);
      setPage(0);
      setRenaming(false);
      setMessage(`Category updated for ${count} items.`);
    });
  }

  return <section className={`stock-panel current-stock ${styles.catalogue}`} id="food-drink-catalogue">
    <header><h2>Food &amp; Drink Catalogue</h2></header>
    <p>Drink availability uses the shared Bar Services stock.</p>
    {!stockCurrent&&<p role="status">{loaded?"Drink availability could not be refreshed.":"Loading catalogue. If it stays unavailable, refresh the page."}</p>}
    <div className={styles.toolbar}>
      <button type="button" disabled={!loaded||busy} onClick={()=>{setEditor("new");setEditorType("FOOD");setRenaming(false);}}>Add menu item</button>
      <button type="button" disabled={!loaded||busy||!products.length} onClick={()=>{setRenaming(!renaming);setEditor(null);}}>Rename or merge category</button>
    </div>
    {editor&&<form key={editing?.id??"new"} className={styles.editor} onSubmit={save}>
      <h3>{editing?"Edit "+editing.name:"Add menu item"}</h3>
      <label>Item name<input name="name" required maxLength={160} defaultValue={editing?.name}/></label>
      <label>Type<select name="productionClass" value={editorType} onChange={event=>setEditorType(event.target.value as ProductionClass|"")} required={!editing||!!editing.productionClass}>
        {editing?.productionClass===null&&editing&&<option value="">Unclassified</option>}
        <option value="FOOD">Food</option><option value="DRINK">Drink</option>
      </select></label>
      <CategoryPicker key={editorType} label="Category" name="category" options={editorCategories}
        current={editing?.category??(editorCategories.includes(category)?category:"")}/>
      <label>Selling price (₦ per serving or unit)<input name="sellingPrice" type="number" min="0" max="100000000" step="0.01" required defaultValue={editing?editing.sellingPriceMinor/100:undefined}/></label>
      {editorType==="DRINK"&&<details className={styles.stockOption}>
        <summary>Carton size for stock intake</summary>
        <label>Bottles or cans per carton<input name="packageSize" type="number" min="1" max="1000" step="1" required defaultValue={editing?.packageSize??1}/></label>
      </details>}
      <div className={styles.toolbar}><button disabled={busy}>Save menu item</button><button type="button" disabled={busy} onClick={()=>setEditor(null)}>Cancel</button></div>
    </form>}
    {renaming&&<form className={styles.editor} onSubmit={renameCategory}>
      <h3>Rename or merge category</h3>
      <label>Type<select value={categoryType} onChange={event=>setCategoryType(event.target.value as ProductionClass)}>
        <option value="FOOD">Food</option><option value="DRINK">Drink</option>
      </select></label>
      <label>Current category<select key={categoryType} name="category" defaultValue="" required>
        <option value="" disabled>Choose a category</option>
        {categoryOptions.map(value=><option key={value}>{value}</option>)}
      </select></label>
      <CategoryPicker key={categoryType} label="Destination category" name="newCategory" options={categoryOptions}/>
      <div className={styles.toolbar}><button disabled={busy}>Save category</button><button type="button" disabled={busy} onClick={()=>setRenaming(false)}>Cancel</button></div>
    </form>}
    <div className={styles.toolbar}>
      <input aria-label="Search food or drinks" placeholder="Search food or drinks…" value={query} onChange={event=>{setQuery(event.target.value);setPage(0);}}/>
      <select aria-label="Filter product category" value={category} onChange={event=>{setCategory(event.target.value);setPage(0);}}>
        <option value="">All categories</option>{categories.map(value=><option key={value}>{value}</option>)}
      </select>
    </div>
    <div className="table-scroll"><table><thead><tr>
      {["Item","Type","Category","Selling price","Bar Services stock","Actions"].map(label=><th scope="col" key={label}>{label}</th>)}
    </tr></thead><tbody>{matches.slice(currentPage*pageSize,(currentPage+1)*pageSize).map(product=><tr key={product.id}>
      <td><strong>{product.name}</strong><small>{product.sku}</small></td>
      <td>{product.productionClass==="FOOD"?"Food":product.productionClass==="DRINK"?"Drink":"Unclassified"}</td>
      <td>{product.category}</td>
      <td>{naira(product.sellingPriceMinor)}</td>
      <td>{product.productionClass==="DRINK" ? <DrinkAvailability stock={product.barStock} balances={product.barBalances} available={stockCurrent&&sharedBarConfigured}/> : "—"}</td>
      <td><div className={styles.toolbar}>
        <button type="button" disabled={busy} onClick={()=>{setEditor(product);setEditorType(product.productionClass??"");setRenaming(false);document.getElementById("food-drink-catalogue")?.scrollIntoView({block:"start"});}}>Edit</button>
        {product.productionClass==="DRINK"&&stockCurrent&&sharedBarConfigured&&<button type="button" onClick={()=>{
          window.dispatchEvent(new CustomEvent("restock-drink",{detail:product.id}));
          document.getElementById("store-stock-register")?.scrollIntoView({block:"start"});
        }}>Restock</button>}
        {product.productionClass&&<button type="button" disabled={busy} onClick={()=>remove(product)}>Remove</button>}
      </div></td>
    </tr>)}</tbody></table></div>
    {loaded&&!matches.length&&<p>No matching active products.</p>}
    {pages>1&&<nav className={`${styles.toolbar} ${styles.pager}`} aria-label="Catalogue pages"
      onTouchStart={event=>{
        const touch=event.touches[0];
        swipeStart.current=event.touches.length===1&&touch?{x:touch.clientX,y:touch.clientY}:null;
      }} onTouchEnd={swipePage} onTouchCancel={()=>{swipeStart.current=null;}}>
      <button type="button" disabled={currentPage===0} onClick={()=>movePage(-1)}>Previous</button>
      <span role="status">{currentPage*pageSize+1}–{Math.min((currentPage+1)*pageSize,matches.length)} of {matches.length}</span>
      <button type="button" disabled={currentPage+1===pages} onClick={()=>movePage(1)}>Next</button>
    </nav>}
    {message&&<p role="status">{message}</p>}
  </section>;
}

function DrinkAvailability({stock,balances,available}:{stock:Product["barStock"];balances:Product["barBalances"];available:boolean}){
  if(!available)return <>Unavailable</>;
  if(!stock)return <>Stock not recorded</>;
  const counts=balances?.length?balances:[stock];
  const status=counts.every(row=>row.quantity<=0)?"Out of stock":counts.some(row=>row.quantity>row.reorderLevel&&row.quantity>0)?"In stock":"Low stock";
  return <>
    <span className={`stock-badge ${status.toLowerCase().replaceAll(" ","_")}`}>{status}</span>
    {counts.map(row=><small key={row.unit??"default"}>{row.quantity} {row.unit??"bottles / cans"}</small>)}
  </>;
}
