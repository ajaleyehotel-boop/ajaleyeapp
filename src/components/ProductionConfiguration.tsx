"use client";
import {useEffect,useState} from "react";
import {ProductPriceManager} from "@/components/ProductPriceManager";

type Product={id:string;name:string;category:string;productionClass:"FOOD"|"DRINK"|null};
export function ProductionConfiguration(){
 const[products,setProducts]=useState<Product[]>([]),[message,setMessage]=useState("");
 async function load(){const response=await fetch("/api/owner/production-config",{cache:"no-store"});if(response.ok)setProducts((await response.json()).products)}
 useEffect(()=>{let active=true;void fetch("/api/owner/production-config",{cache:"no-store"}).then(response=>response.ok?response.json():null).then(body=>{if(active&&body)setProducts(body.products)});return()=>{active=false}},[]);
 async function update(productId:string,productionClass:"FOOD"|"DRINK"){const response=await fetch("/api/owner/production-config",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({productId,productionClass})});setMessage(response.ok?"Production configuration saved.":"Configuration could not be saved.");if(response.ok)await load()}
 const pending=products.filter(product=>!product.productionClass);
 return <><section className="stock-panel current-stock"><header><div><h2>Production routing configuration</h2></div><span>{pending.length} require configuration</span></header><p>Classify each item explicitly. Food always routes to Kitchen; drinks route to the selected Indoor Bar or Lounge service destination. Historical order-item destinations are unchanged.</p><div className="table-scroll"><table><thead><tr><th>Item</th><th>Category</th><th>Production class</th></tr></thead><tbody>{products.map(product=><tr key={product.id}><td><b>{product.name}</b></td><td>{product.category}</td><td><select aria-label={`${product.name} production class`} value={product.productionClass??""} onChange={event=>void update(product.id,event.target.value as "FOOD"|"DRINK")}><option value="" disabled>Needs configuration</option><option value="FOOD">Food - Kitchen</option><option value="DRINK">Drink - service bar</option></select></td></tr>)}</tbody></table></div>{message&&<p role="status">{message}</p>}</section><ProductPriceManager/></>
}
