"use client";

import { PersonNameInput } from "@/components/PersonNameInput";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { RemainingData } from "@/lib/staff-remaining";
import { Badge, Empty, Panel, money } from "@/components/StaffRedesignUI";
import { LockCard, SearchBox, Modal, stamp, useStaffService, type Proof } from "@/components/StaffRemainingShared";
import { StaffServiceVerification } from "@/components/StaffServiceVerification";
import { staffPaymentLabels, staffPaymentMethods, type StaffPaymentMethod } from "@/lib/staff-payment-method";
import { orderDateKey } from "@/lib/staff-order-view";

type Receipt = {
  reference: string; order: string; originalStaff: string; cashier: string; terminal: string;
  method: StaffPaymentMethod; amount: number; previousBalance: number; balance: number; tendered: number; change: number; at: string;
};
type Outcome = StaffPaymentMethod | "UNPAID";
const outcomes: {value: Outcome; label: string}[] = [
  ...staffPaymentMethods.map(value => ({value, label: staffPaymentLabels[value]})),
  {value: "UNPAID", label: "Save as Debt"},
];

export function StaffPaymentsPage({ data, orderId, inline = false }: { data: RemainingData; orderId?: string; inline?: boolean }) {
  const session = useStaffService("PAYMENT");
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [method, setMethod] = useState<Outcome>("CASH");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [enteredAmount, setEnteredAmount] = useState<{ orderId: string; balance: number; value: string }>();
  const [pending, setPending] = useState<{ body: Record<string, unknown>; staffUserId: string; reference: string; form: HTMLFormElement } | null>(null);
  const queue = data.orders.filter(order => order.balance > 0
    && (!session.proof || order.staffUserId === session.proof.staff.id)
    && `${order.reference} ${order.location} ${order.staff}`.toLowerCase().includes(query.trim().toLowerCase()));
  const order = selected ? queue.find(item => item.id === selected) : orderId ? queue.find(item => item.id === orderId) : queue[0];
  const requested = data.orders.find(item => item.id === orderId);
  const amountValue = order && enteredAmount && enteredAmount.orderId === order.id && enteredAmount.balance === order.balance
    ? enteredAmount.value : order ? String(order.balance / 100) : "";
  const amountMinor = Math.round(Number(amountValue) * 100);
  const remainingDebt = order ? Math.max(0, order.balance - amountMinor) : 0;
  const debtFields = (fields: FormData) => ({
    customerName: fields.get("customerName") ?? undefined,
    phone: fields.get("phone") ?? undefined,
    customerEmail: fields.get("customerEmail") || undefined,
    promisedDate: fields.get("promisedDate") ?? undefined,
  });
  const collected = data.orders.flatMap(item => item.payments)
    .filter(payment => payment.method === "CASH" ? ["RECORDED", "VERIFIED", "SETTLED"].includes(payment.status)
      : !["ROOM_CHARGE", "COMPLIMENTARY"].includes(payment.method) && ["VERIFIED", "SETTLED"].includes(payment.status));

  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = method === "UNPAID"
      ? { action: "MARK_UNPAID", id: order.id, ...debtFields(fields) }
      : {
        action: "PAY", id: order.id, method,
        amount: Math.round(Number(fields.get("amount")) * 100), ...debtFields(fields),
        ...(method === "CASH" ? { tendered: Math.round(Number(fields.get("tendered")) * 100) }
          : { confirmed: fields.has("confirmed"), ...(method === "BANK_TRANSFER"
            ? { transferReference: fields.get("transferReference") }
            : { terminalReference: fields.get("terminalReference") }) }),
      };
    session.setMessage("");
    setPending({ body, staffUserId: order.staffUserId, reference: order.reference, form });
  }

  async function verifyAndSave(proof: Proof) {
    if (!pending || session.busy) return;
    if (proof.staff.id !== pending.staffUserId) {
      session.setMessage("Use the Staff ID and PIN of the employee who took this order.");
      return;
    }
    const result = await session.send(pending.body, false, false, proof);
    if (!result) return;
    pending.form.reset();
    setEnteredAmount(undefined);
    setPending(null);
    if (result.receipt) setReceipt(result.receipt);
    else setReceipt(null);
    session.setMessage(pending.body.action === "MARK_UNPAID" ? "Outstanding balance saved in Debtors."
      : result.orderCompleted ? "Payment recorded. The order is completed."
      : result.receipt?.balance === 0 ? "Payment recorded. Mark the order served to complete it."
      : "Partial payment recorded. The remaining balance is in Debtors.");
  }

  return <div className="st8">
    {!pending && session.message && <p role="status" className="r7-notice">{session.message}</p>}
    {!inline && <div className="st8-title"><h2>Payments</h2>
      <p>The employee who opened the order verifies with their Staff ID and PIN, then records cash, a bank transfer, a POS card payment, or an unpaid balance.</p>
      <div className="st8-actions"><Link href="/staff/orders">Orders &amp; service</Link><Link href="/staff/debtors">Debtors</Link></div>
    </div>}
    <div className={inline ? undefined : "st8-payment-grid"}>
      {!inline && <Panel title={`Payment Queue (${queue.length})`} action={<SearchBox value={query} onChange={setQuery}/>}>
        <div className="st8-payment-queue">{queue.map(item => <button type="button" key={item.id} className={order?.id === item.id ? "selected" : ""} onClick={() => setSelected(item.id)}>
          <span><b>{item.reference}</b><small>{item.location} · {stamp(item.at)}</small></span><strong>{money(item.balance)}</strong><small>Original order: {item.staff}</small>
        </button>)}</div>
        {!queue.length && <Empty title="No orders awaiting payment" detail="Orders available at this station appear here."/>}
      </Panel>}
      <Panel title={order ? `Close Out — ${order.reference}` : "Close Out Order"}>{order ? <>
        <p className="st8-muted">Attended by {order.staff} ({order.staffId})</p>
        <div className="st8-bill-lines">{order.items.map(item => <div key={item.id}><span>{item.qty} × {item.name}</span><b>{money(item.total)}</b></div>)}</div>
        <div className="st8-summary-row">Order total <b>{money(order.total)}</b></div>
        <div className="st8-summary-row">Previous payments <b>{money(order.paid)}</b></div>
        <div className="st8-summary-row st8-gold-text">Outstanding balance <b>{money(order.balance)}</b></div>
        {order.debtorName && <p className="st8-muted">Balance recorded against {order.debtorName}.</p>}
        <fieldset disabled={session.busy} className="st8-fieldset">
          <legend>Payment outcome</legend>
          <div className="st8-methods">{outcomes.map(({value, label}) =>
            <button key={value} type="button" className={method === value ? "active" : ""} aria-pressed={method === value} onClick={() => setMethod(value)}>{label}</button>)}</div>
          <form key={`${order.id}-${method}`} className="st8-form" onSubmit={event => void record(event)}>
            {method === "UNPAID" ? <DebtorFields/> : <>
              <label>Amount received (₦)<input name="amount" type="number" min="0.01" max={order.balance / 100} step="0.01"
                value={amountValue} onChange={event => setEnteredAmount({ orderId: order.id, balance: order.balance, value: event.target.value })} required/></label>
              {amountMinor > 0 && remainingDebt > 0 && <>
                <div className="st8-summary-row">Balance to record as debt <b>{money(remainingDebt)}</b></div>
                {!order.debtorName && <DebtorFields/>}
              </>}
              {method === "CASH" ? <label>Cash tendered (₦)<input name="tendered" type="number" min="0.01" step="0.01" required/></label> : method === "BANK_TRANSFER" ? <>
                <label>Bank transfer reference (optional)<input name="transferReference" maxLength={100}/></label>
                <label><input name="confirmed" type="checkbox" required/> I verified the credit in the hotel bank account.</label>
              </> : <>
                <label>Terminal transaction reference (optional)<input name="terminalReference" minLength={4} maxLength={80} pattern="[A-Za-z0-9\-]+"/></label>
                <label><input name="confirmed" type="checkbox" required/> The terminal approved this amount.</label>
                <p className="st8-muted">If available, enter the reference from the approval slip.</p>
              </>}
            </>}
            <button className="r7-gold" type="submit">{method === "UNPAID" ? "Save as Debtor" : "Record Payment"}</button>
          </form>
        </fieldset>
      </> : requested && requested.balance <= 0 ? <p role="status" className="st8-muted">Paid in full</p> : <Empty title={orderId ? "Selected order unavailable for checkout" : "Select an order"} detail={requested && session.proof ? "Verify as the employee who took this order." : orderId ? "This order is unavailable in the current checkout queue." : "Choose an outstanding order."}/>}</Panel>
      {(!inline || receipt) && <Panel title="Receipt" action={<button type="button" disabled={!receipt} onClick={() => window.print()}>Print</button>}>
        {receipt ? <article className="st8-receipt"><h3>{receipt.reference}</h3><dl>
          {[["Order",receipt.order],["Attended by",receipt.originalStaff],["Collected by",receipt.cashier],["Recorded at station",receipt.terminal],["Date",stamp(receipt.at)],
            ["Method",staffPaymentLabels[receipt.method]],["Received",money(receipt.amount)],["Outstanding",money(receipt.balance)],
            ...(receipt.method === "CASH" ? [["Tendered",money(receipt.tendered)],["Change",money(receipt.change)]] : [])]
            .map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl></article> : <Empty title="No receipt selected" detail="A receipt appears after payment is saved."/>}
      </Panel>}
    </div>
    {pending && <Modal title={`Confirm ${pending.reference}`} close={() => { if (!session.busy) { setPending(null); session.setMessage(""); } }}>
      {session.busy ? <p role="status">Saving…</p> : <StaffServiceVerification purpose="PAYMENT" submitLabel="Verify and save" onVerified={proof => { void verifyAndSave(proof); }}/>}
      {session.message && <p role="alert" className="r7-notice">{session.message}</p>}
    </Modal>}
    {!inline && <><Panel title="Recent Payments"><div className="r7-table-wrap"><table>
      <thead><tr>{["Receipt","Date","Cashier","Method","Amount","Status"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{collected.slice(0, 12).map(payment => <tr key={payment.id}><td>{payment.reference}</td><td>{stamp(payment.at)}</td><td>{payment.staff}</td><td>{staffPaymentMethods.find(method => method === payment.method) ? staffPaymentLabels[payment.method as StaffPaymentMethod] : payment.method}</td><td>{money(payment.amount)}</td><td><Badge tone="green">Received</Badge></td></tr>)}</tbody>
    </table></div>{!collected.length && <Empty title="No recorded transactions"/>}</Panel>
    <LockCard/></>}
  </div>;
}

function DebtorFields() {
  return <div className="st8-form-grid">
    <label>Customer name<PersonNameInput name="customerName" required maxLength={120}/></label>
    <label>Phone number<input name="phone" type="tel" required maxLength={30}/></label>
    <label>Email (optional)<input name="customerEmail" type="email" maxLength={180}/></label>
    <label>Promised payment date<input name="promisedDate" type="date" min={orderDateKey(new Date().toISOString())} required/></label>
  </div>;
}
