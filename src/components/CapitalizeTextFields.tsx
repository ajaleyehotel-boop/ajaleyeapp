"use client";

import { useEffect } from "react";

const exactValueField = /identifier|username|password|email|pin$|code$|reference$|sku$|token$|staffid$|accountid$|url$|serial|tag$/i;
const firstLetter = /^(\s*)(\p{L})/u;

function capitalize(event: Event) {
  if (event instanceof InputEvent && event.isComposing) return;
  const field = event.target;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  if (field instanceof HTMLInputElement && field.type !== "text") return;
  if (field.readOnly || field.disabled || exactValueField.test(field.name)) return;
  if (["off", "none", "characters"].includes(field.getAttribute("autocapitalize") ?? "")) return;
  if (/username|password|email|one-time-code|url/.test(field.autocomplete)) return;

  const value = field.value.replace(firstLetter, (_, space: string, letter: string) => space + letter.toUpperCase());
  if (value === field.value) return;
  const { selectionStart, selectionEnd, selectionDirection } = field;
  const extra = value.length - field.value.length;
  const capitalEnd = field.value.match(firstLetter)?.[0].length ?? 0;
  const prototype = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  // Use the native setter so controlled React fields still detect the input change.
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
  if (selectionStart !== null && selectionEnd !== null) {
    field.setSelectionRange(selectionStart + (selectionStart >= capitalEnd ? extra : 0),
      selectionEnd + (selectionEnd >= capitalEnd ? extra : 0), selectionDirection ?? undefined);
  }
  if (event.type === "compositionend") field.dispatchEvent(new Event("input", { bubbles: true }));
}

export function CapitalizeTextFields() {
  useEffect(() => {
    document.addEventListener("input", capitalize, true);
    document.addEventListener("compositionend", capitalize, true);
    return () => {
      document.removeEventListener("input", capitalize, true);
      document.removeEventListener("compositionend", capitalize, true);
    };
  }, []);
  return null;
}
