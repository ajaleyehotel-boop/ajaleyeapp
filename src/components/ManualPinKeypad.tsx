"use client";

import "./manual-pin-keypad.css";

export function ManualPinKeypad({ label, value, onChange, disabled }: {
  label: string; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  return <fieldset className="manual-pin" disabled={disabled}>
    <legend>{label}</legend>
    <p role="status" aria-label={`${value.length} of 4 digits entered`}>
      <span aria-hidden="true">{"●".repeat(value.length)}{"○".repeat(4 - value.length)}</span>
    </p>
    <div className="manual-pin-keys">
      {[1, 2, 3, 4, 5, 6, 7, 8, 9, "Clear", 0, "Delete"].map(key =>
        <button key={key} type="button" disabled={typeof key === "number" ? value.length === 4 : !value}
          onClick={() => onChange(key === "Clear" ? "" : key === "Delete" ? value.slice(0, -1) : value + key)}>{key}</button>)}
    </div>
  </fieldset>;
}
