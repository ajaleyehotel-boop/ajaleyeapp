"use client";

import { useState, type ReactNode } from "react";
import type { GuestMenuCard, GuestProduct } from "@/lib/guest-menu";

export function MenuMealChoices({ card, children }: {
  card: GuestMenuCard;
  children: (product: GuestProduct, selectors: ReactNode) => ReactNode;
}) {
  const [soup, setSoup] = useState(card.choices[0].soup);
  const [protein, setProtein] = useState(card.choices[0].protein);
  const soups = [...new Set(card.choices.map((choice) => choice.soup))];
  const selectedSoup = soups.includes(soup) ? soup : soups[0];
  const available = card.choices.filter((choice) => choice.soup === selectedSoup);
  const choice = available.find((option) => option.protein === protein) ?? available[0];
  const proteins = [...new Set(available.map((option) => option.protein))];

  return children(choice.product, <>
    {soups.some(Boolean) && <label>Soup <select value={selectedSoup} onChange={(event) => setSoup(event.target.value)}>
      {soups.map((option) => <option key={option} value={option}>{option || "No soup"}</option>)}
    </select></label>}
    {proteins.some(Boolean) && <label>Protein <select value={choice.protein} onChange={(event) => setProtein(event.target.value)}>
      {proteins.map((option) => <option key={option} value={option}>{option || "No protein"}</option>)}
    </select></label>}
  </>);
}
