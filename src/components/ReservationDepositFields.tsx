import { staffPaymentLabels,staffPaymentMethods } from "@/lib/staff-payment-method";

const money=new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2});

export function ReservationDepositFields({rooms,nights}:{rooms:readonly {id:string;label:string;rateMinor:number}[];nights:number}){
  if(!rooms.length)return null;
  return <fieldset className="rc-form-wide">
    <legend>Payment to reserve rooms</legend>
    <p>Record an amount received for each room. The balance is due before check-in.</p>
    {rooms.map(room=><div key={room.id} className="rc-form-grid">
      <label>{room.label} · Payment received (₦)<input name={`deposit:${room.id}`} type="number" min="0.01"
        max={(room.rateMinor*nights/100).toFixed(2)} step="0.01" required/>
        <small>Room total {money.format(room.rateMinor*nights/100)}</small>
      </label>
      <label>Lodgers · {room.label}<input name={`lodgers:${room.id}`} type="number" min="1" max="100" defaultValue="1" required/></label>
    </div>)}
    <label>Payment method<select name="depositMethod">{staffPaymentMethods.map(method=><option key={method} value={method}>{staffPaymentLabels[method]}</option>)}</select></label>
    <label><span><input name="depositConfirmed" type="checkbox" required/> I confirm these amounts were received.</span></label>
  </fieldset>;
}
