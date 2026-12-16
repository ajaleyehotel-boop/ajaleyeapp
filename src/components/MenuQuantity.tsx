"use client";

import { useState } from "react";
import styles from "./MenuQuantity.module.css";

export function MenuQuantity({ name, maximum, disabled, onAdd }: {
  name: string;
  maximum: number;
  disabled?: boolean;
  onAdd: (quantity: number) => void;
}) {
  const [value, setValue] = useState("1");
  const quantity = Number(value);
  const canAdd = Number.isInteger(quantity) && quantity >= 1 && quantity <= maximum;
  return <div className={styles.quantity}>
    <label>Qty
      <input type="number" inputMode="numeric" min={1} max={Math.max(1, maximum)} step={1}
        aria-label={`Quantity for ${name}`} value={value}
        onChange={(event) => setValue(event.target.value)} disabled={disabled || maximum < 1} />
    </label>
    <button type="button" disabled={disabled || !canAdd} aria-label={`Add ${name}`} onClick={() => {
      onAdd(quantity);
      setValue("1");
    }}>Add</button>
  </div>;
}
