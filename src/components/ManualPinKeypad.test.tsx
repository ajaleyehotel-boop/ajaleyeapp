// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { ManualPinKeypad } from "./ManualPinKeypad";

it("requires keypad entry and exposes no field for credential autofill", () => {
  function Example() {
    const [pin, setPin] = useState("");
    return <ManualPinKeypad label="Manager PIN" value={pin} onChange={setPin}/>;
  }
  render(<Example/>);
  const keypad = screen.getByRole("group", { name: "Manager PIN" });
  expect(keypad.querySelector("input, textarea, [contenteditable]")).toBeNull();
  for (const digit of ["0", "2", "3", "4"]) fireEvent.click(within(keypad).getByRole("button", { name: digit }));
  expect(within(keypad).getByRole("status", { name: "4 of 4 digits entered" })).toBeTruthy();
  expect(within(keypad).getByRole<HTMLButtonElement>("button", { name: "5" }).disabled).toBe(true);
  fireEvent.click(within(keypad).getByRole("button", { name: "Clear" }));
  expect(within(keypad).getByRole("status", { name: "0 of 4 digits entered" })).toBeTruthy();
});
