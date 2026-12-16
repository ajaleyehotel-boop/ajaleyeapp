"use client";

export function EditStockUnitButton({id}:{id:string}){
  return <button type="button" onClick={()=>{
    window.dispatchEvent(new CustomEvent("edit-stock-unit",{detail:id}));
    document.getElementById("store-stock-register")?.scrollIntoView({block:"start"});
  }}>Edit unit</button>;
}
