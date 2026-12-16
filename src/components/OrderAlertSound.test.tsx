// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OrderAlertSound } from "./OrderAlertSound";

it("keeps announcing active Kitchen alerts until the corresponding stages change", async () => {
  vi.useFakeTimers();
  const speak = vi.fn();
  const cancel = vi.fn();
  vi.stubGlobal("speechSynthesis", { speak, cancel });
  vi.stubGlobal("SpeechSynthesisUtterance", class {
    constructor(public text: string) {}
  });
  vi.stubGlobal("AudioContext", class {
    state = "running";
    close = vi.fn();
    resume = vi.fn();
    createOscillator() {
      return { frequency: { setValueAtTime: vi.fn() }, connect: () => ({ connect: vi.fn() }), start: vi.fn(), stop: vi.fn() };
    }
    createGain() {
      return { gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() } };
    }
  });
  const view = render(<OrderAlertSound pending={1} ready={1} label="awaiting acceptance" announcement="Incoming order"/>);
  try {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enable order alert sound" })); });
    expect(speak.mock.lastCall?.[0].text).toBe("Incoming order. Food is ready");
    act(() => { vi.advanceTimersByTime(5000); });
    expect(speak).toHaveBeenCalledTimes(2);

    view.rerender(<OrderAlertSound pending={0} ready={1} label="awaiting acceptance" announcement="Incoming order"/>);
    expect(cancel).toHaveBeenCalled();
    expect(speak.mock.lastCall?.[0].text).toBe("Food is ready");

    view.rerender(<OrderAlertSound pending={0} ready={0} label="awaiting acceptance" announcement="Incoming order"/>);
    act(() => { vi.advanceTimersByTime(10000); });
    expect(speak).toHaveBeenCalledTimes(3);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
