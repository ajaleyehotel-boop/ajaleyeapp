"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Settings2 } from "lucide-react";
import { ManualPinKeypad } from "@/components/ManualPinKeypad";
import type { ManagerOrder } from "@/lib/manager-orders";

const actions = ["Assign Staff", "Priority", "Request Explanation", "Review Cancellation"] as const;
type Action = typeof actions[number];
type Task = { id: string; title: string; status: string; version: number };
type Staff = { id: string; name: string; outlets: { id: string }[] };
type RequestRow = { id: string; reason: string; staff: string | null; kind: "order" | "item"; item?: string };

export function ManagerOrderActions({ order }: { order: ManagerOrder }) {
  const router = useRouter();
  const [action, setAction] = useState<Action | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  const closed = ["CANCELLED", "VOIDED"].includes(order.status);
  const cancellation = action === "Review Cancellation";
  const assign = action === "Assign Staff";

  async function open(next: Action) {
    setAction(next);
    setMessage("");
    setPin("");
    setLoaded(false);
    setBusy(true);
    try {
      const endpoint = next === "Review Cancellation" ? "order-cancellations" : "tasks";
      const response = await fetch(`/api/manager/${endpoint}?orderId=${encodeURIComponent(order.id)}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (next === "Review Cancellation") setRequests(data.requests);
      else {
        setTasks((data.tasks as Task[]).filter(task => !["COMPLETED", "CANCELLED"].includes(task.status)));
        setStaff((data.staff as Staff[]).filter(person => person.outlets.some(outlet => outlet.id === order.outletId)));
      }
      setLoaded(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not open this action.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (closed || busy || !action) return;
    const fields = new FormData(event.currentTarget);
    const task = tasks.find(row => row.id === fields.get("task"));
    if (!cancellation && !assign && !task) return;
    const request = requests.find(row => row.id === fields.get("request"));
    if (cancellation && (!request || pin.length !== 6)) return;
    const body = cancellation ? { id: fields.get("request"), decision: fields.get("decision"), note: fields.get("note"), pin }
      : {
          idempotencyKey: crypto.randomUUID(),
          ...(assign ? {
            action: "CREATE", type: "ORDER_FOLLOW_UP", orderId: order.id, serviceArea: order.outletId,
            title: fields.get("title"), assignedToId: fields.get("employee"),
          } : {
            taskId: task?.id, expectedVersion: task?.version,
            ...(action === "Priority" ? { action: "PRIORITY", priority: fields.get("priority") }
              : { action: "REQUEST_EXPLANATION", note: fields.get("note") }),
          }),
        };
    setBusy(true);
    setPin("");
    setMessage("");
    try {
      const endpoint = !cancellation ? "/api/manager/tasks" : request?.kind === "item"
        ? "/api/management/order-corrections" : "/api/manager/order-cancellations";
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        if (cancellation && response.status === 409) {
          setAction(null);
          setRequests([]);
          router.refresh();
        }
        throw new Error(data.error);
      }
      if (request) setRequests(current => current.filter(row => row.id !== request.id));
      setAction(null);
      setMessage(cancellation ? data.outcome : assign ? "Staff follow-up assigned."
        : action === "Priority" ? "Follow-up priority updated." : "Explanation requested.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save this action.");
    } finally {
      setBusy(false);
    }
  }

  const hasOptions = cancellation ? requests.length > 0 : assign ? staff.length > 0 : tasks.length > 0;
  return <section className="order-detail-panel supervisor-actions">
    <h3><Settings2/>Supervisor Actions</h3>
    <div className="supervisor-action-row">
      {actions.map(label => <button key={label} type="button" aria-expanded={!closed && action === label} disabled={busy || closed}
        onClick={() => action === label ? (setAction(null), setMessage("")) : void open(label)}>{label}</button>)}
    </div>
    {!closed && action && loaded && !hasOptions && <p role="status">{cancellation ? "No pending cancellation requests for this order."
      : assign ? "No eligible staff are assigned to this service area." : "Assign a staff follow-up for this order first."}</p>}
    {!closed && action && loaded && hasOptions && <form className="manager-task-form" key={action} onSubmit={submit} autoComplete="off">
      {cancellation ? <>
        <label>Cancellation request<select name="request" required>{requests.map(row => <option key={row.id} value={row.id}>{row.item ?? (row.kind === "order" ? "Whole order" : "Item removal")} · {row.staff ?? "Staff"} · {row.reason}</option>)}</select></label>
        <label>Decision<select name="decision" defaultValue="" required><option value="" disabled>Select a decision</option><option value="APPROVE">Approve cancellation</option><option value="REJECT">Reject request</option></select></label>
        <label>Decision reason<input name="note" required minLength={5} maxLength={500}/></label>
        <ManualPinKeypad label="Manager PIN" digits={6} value={pin} onChange={setPin} disabled={busy}/>
      </> : assign ? <>
        <label>Employee<select name="employee" defaultValue="" required><option value="" disabled>Select staff</option>{staff.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label>Follow-up<input name="title" required minLength={3} maxLength={160} defaultValue={`Follow up on ${order.reference}`}/></label>
      </> : <>
        <label>Follow-up<select name="task" required>{tasks.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}</select></label>
        {action === "Priority" ? <label>Priority<select name="priority" defaultValue="HIGH">{["LOW", "NORMAL", "HIGH", "URGENT"].map(priority => <option key={priority}>{priority}</option>)}</select></label>
          : <label>Explanation requested<textarea name="note" required maxLength={1000}/></label>}
      </>}
      <button type="submit" disabled={busy || (cancellation && pin.length !== 6)}>Save</button>
    </form>}
    {busy && <p role="status">{loaded ? "Saving…" : "Loading…"}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}
