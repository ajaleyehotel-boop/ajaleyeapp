"use client";

import {useRef,useState,type ReactNode,type TouchEvent} from "react";
import {VerifyPaymentButton} from "@/components/MoneyControls";
import type {MoneyReceipt} from "@/lib/money";
import styles from "./MoneyReceiptList.module.css";

const pageSize=5;
const money=new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"});
const dateTime=new Intl.DateTimeFormat("en-NG",{
  day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Lagos",
});
const columns=["Date and time","Outlet","Customer","Method","Reference","Amount","Status","Operator","Action"];

export function MoneyReceiptList({receipts,title,connected}:{receipts:MoneyReceipt[];title:string;connected:boolean}){
  const [page,setPage]=useState(0);
  const touchStart=useRef<{x:number;y:number}|null>(null);
  const pages=Math.max(1,Math.ceil(receipts.length/pageSize));
  const activePage=Math.min(page,pages-1);
  const first=activePage*pageSize;
  const visible=receipts.slice(first,first+pageSize);

  function turn(step:number){
    setPage(Math.min(pages-1,Math.max(0,activePage+step)));
  }

  function swipe(event:TouchEvent){
    const start=touchStart.current;
    touchStart.current=null;
    const end=event.changedTouches[0];
    if(!start||!end)return;
    const dx=end.clientX-start.x;
    if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(end.clientY-start.y)*1.4)turn(dx<0?1:-1);
  }

  return <section id="money-receipts" className={`money-panel ${styles.receipts}`} aria-labelledby="money-receipt-title"
    onTouchStart={event=>{
      const touch=event.touches[0];
      touchStart.current=event.touches.length===1&&touch?{x:touch.clientX,y:touch.clientY}:null;
    }} onTouchCancel={()=>{touchStart.current=null;}} onTouchEnd={swipe}>
    <header className="money-panel-title"><h2 id="money-receipt-title">{title}</h2></header>
    {visible.length>0?<div className="table-scroll"><table>
      <thead><tr>{columns.map(column=><th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{visible.map(receipt=>{
        const action=receipt.method==="BANK_TRANSFER"&&["PENDING","RECORDED"].includes(receipt.status)
          ? <VerifyPaymentButton paymentId={receipt.id}/>
          : receipt.method==="POS_CARD"&&receipt.status==="VERIFIED"
            ? <VerifyPaymentButton paymentId={receipt.id} action="SETTLE"/> : "—";
        const cells:ReactNode[]=[
          dateTime.format(new Date(receipt.time)),receipt.outlet,receipt.customer,receipt.method.replaceAll("_"," "),
          receipt.reference,<strong key="amount">{money.format(receipt.amountMinor/100)}</strong>,
          <span key="status" className={`money-status ${receipt.status.toLowerCase()}`}>{receipt.status}</span>,receipt.staff,action,
        ];
        return <tr key={receipt.id}>{cells.map((cell,index)=><td key={columns[index]} data-label={columns[index]}>{cell}</td>)}</tr>;
      })}</tbody>
    </table></div>:<p className="money-empty">{connected?"No matching records for this period.":"Receipt records are unavailable."}</p>}
    {receipts.length>0&&<nav className={styles.pagination} aria-label="Receipt pages">
      <button type="button" onClick={()=>turn(-1)} disabled={activePage===0}>Previous</button>
      <span role="status">{first+1}–{first+visible.length} of {receipts.length}</span>
      <button type="button" onClick={()=>turn(1)} disabled={activePage+1>=pages}>Next</button>
    </nav>}
  </section>;
}
