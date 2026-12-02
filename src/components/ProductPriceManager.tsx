"use client";
import {useEffect,useMemo,useState} from "react";

type Product={
  id:string;
  name:string;
  sku:string;
  category:string;
  productionClass:"FOOD"|"DRINK"|null;
  packageSize:number;
  costPriceMinor:number;
  sellingPriceMinor:number;
};

const naira=(minor:number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(minor/100);

export function ProductPriceManager(){
  const[products,setProducts]=useState<Product[]>([]);
  const[query,setQuery]=useState("");
  const[category,setCategory]=useState("");
  const[message,setMessage]=useState("");
  const[saving,setSaving]=useState("");
  const categories=useMemo(()=>Array.from(new Set(products.map(product=>product.category))).sort((a,b)=>a.localeCompare(b)),[products]);
  const filtered=useMemo(()=>products.filter(product=>(!category||product.category===category)&&`${product.name} ${product.sku} ${product.category}`.toLowerCase().includes(query.toLowerCase())),[products,query,category]);

  useEffect(()=>{
    void fetch("/api/management/product-prices",{cache:"no-store"}).then(async response=>{
      const body=await response.json();
      if(response.ok)setProducts(body.products);
      else setMessage(body.error);
    }).catch(()=>setMessage("Prices are unavailable."));
  },[]);

  function moneyChange(id:string,field:"costPriceMinor"|"sellingPriceMinor",value:string){
    setProducts(rows=>rows.map(row=>row.id===id?{...row,[field]:Math.max(0,Math.round(Number(value||0)*100))}:row));
  }

  function packChange(id:string,value:string){
    setProducts(rows=>rows.map(row=>row.id===id?{...row,packageSize:Math.max(1,Math.round(Number(value||1)))}:row));
  }

  async function save(product:Product){
    setSaving(product.id);
    setMessage("");
    try{
      const response=await fetch("/api/management/product-prices",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({productId:product.id,packageSize:product.packageSize,costPriceMinor:product.costPriceMinor,sellingPriceMinor:product.sellingPriceMinor})});
      const body=await response.json().catch(()=>({error:"Price could not be updated."}));
      setMessage(response.ok?`${product.name} prices updated. Staff portals will refresh automatically.`:body.error);
    }catch{
      setMessage("Price could not be updated.");
    }finally{
      setSaving("");
    }
  }

  async function remove(product:Product){
    if(!window.confirm(`Remove ${product.name} from the active staff menu? Existing order history will remain, but unsynced orders containing this item will need attention.`))return;
    setSaving(product.id);
    setMessage("");
    try{
      const response=await fetch("/api/management/product-prices",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({productId:product.id})});
      const body=await response.json().catch(()=>({error:"Food item could not be removed."}));
      if(response.ok){
        setProducts(rows=>rows.filter(row=>row.id!==product.id));
        setMessage(`${product.name} removed from the active menu. Staff portals will refresh automatically.`);
      }else setMessage(body.error);
    }catch{
      setMessage("Food item could not be removed.");
    }finally{
      setSaving("");
    }
  }

  return <section className="stock-panel current-stock management-price-editor">
    <header>
      <div><h2>Food &amp; Drink Catalogue</h2><p>Owner and manager pricing. Cost prices are never sent to staff order screens.</p></div>
      <div className="management-price-filters">
        <select aria-label="Filter product category" value={category} onChange={event=>setCategory(event.target.value)}><option value="">All categories</option>{categories.map(value=><option key={value} value={value}>{value}</option>)}</select>
        <input aria-label="Search products" placeholder="Search food or drinks…" value={query} onChange={event=>setQuery(event.target.value)}/>
      </div>
    </header>
    <div className="table-scroll"><table><thead><tr><th>Item</th><th>Category</th><th>Pack</th><th>Cost / Pack</th><th>Selling / Unit</th><th>Pack Margin</th><th>Actions</th></tr></thead><tbody>{filtered.map(product=><tr key={product.id}>
      <td><b>{product.name}</b><small>{product.sku}</small></td>
      <td>{product.category}</td>
      <td><input aria-label={`${product.name} pack size`} type="number" min="1" step="1" value={product.packageSize} onChange={event=>packChange(product.id,event.target.value)}/></td>
      <td><label>₦<input aria-label={`${product.name} cost price`} type="number" min="0" step="1" value={product.costPriceMinor/100} onChange={event=>moneyChange(product.id,"costPriceMinor",event.target.value)}/></label></td>
      <td><label>₦<input aria-label={`${product.name} selling price`} type="number" min="0" step="1" value={product.sellingPriceMinor/100} onChange={event=>moneyChange(product.id,"sellingPriceMinor",event.target.value)}/></label></td>
      <td>{naira(product.sellingPriceMinor*product.packageSize-product.costPriceMinor)}</td>
      <td><div className="management-price-actions"><button disabled={saving===product.id} onClick={()=>void save(product)}>{saving===product.id?"Working…":"Save"}</button>{product.productionClass==="FOOD"&&<button className="remove" disabled={saving===product.id} onClick={()=>void remove(product)}>Remove</button>}</div></td>
    </tr>)}</tbody></table></div>
    {!filtered.length&&<p>No matching active products are configured.</p>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
