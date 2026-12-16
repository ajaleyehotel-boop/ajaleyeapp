"use client";

import { useRef,useState,type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { staffPaymentLabels,staffPaymentMethods } from "@/lib/staff-payment-method";

export function ManagementReservationPayment({reservationId,balance}:{reservationId:string;balance:number}){
  const router=useRouter();
  const requestId=useRef("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    setBusy(true);
    setMessage("");
    const form=event.currentTarget;
    requestId.current||=crypto.randomUUID();
    try{
      const response=await fetch("/api/management/reservations",{method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...Object.fromEntries(new FormData(form)),reservationId,requestId:requestId.current})});
      const result=await response.json();
      if(!response.ok){
        requestId.current="";
        throw new Error(result.error);
      }
      requestId.current="";
      form.reset();
      setMessage(result.missingSupplies?.length?`Payment recorded. Supplies pending: ${result.missingSupplies.join(", ")}.`:"Payment recorded.");
      router.refresh();
    }catch(error){setMessage(error instanceof Error?error.message:"Could not confirm the payment.");}
    finally{setBusy(false);}
  }
  return <details className="management-reservation">
    <summary>Record payment</summary>
    <form onSubmit={save}>
      <fieldset disabled={busy}>
        <label>Amount received (₦)<input name="amountNaira" type="number" min="0.01" max={(balance/100).toFixed(2)} step="0.01" required/></label>
        <label>Lodgers<input name="lodgers" type="number" min="1" max="100" defaultValue="1" required/></label>
        <label>Method<select name="method">{staffPaymentMethods.map(method=><option value={method} key={method}>{staffPaymentLabels[method]}</option>)}</select></label>
        <label><span><input name="confirmed" type="checkbox" required/> I confirm this amount was received.</span></label>
        <button disabled={busy}>{busy?"Saving…":"Save payment"}</button>
      </fieldset>
    </form>
    {message&&<p role="status">{message}</p>}
  </details>;
}
