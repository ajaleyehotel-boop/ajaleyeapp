// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OrderAlertSound } from "./OrderAlertSound";

it("plays the recorded Kitchen announcement and stops it on acceptance", async () => {
  const start = vi.fn();
  const stop = vi.fn();
  const speak = vi.fn();
  const buffer = {};
  const decodeAudioData = vi.fn().mockResolvedValue(buffer);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }));
  vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() });
  vi.stubGlobal("SpeechSynthesisUtterance", class {});
  vi.stubGlobal("AudioContext", class {
    state = "running";
    close = vi.fn();
    resume = vi.fn();
    destination = {};
    decodeAudioData = decodeAudioData;
    createBufferSource() { return { connect: vi.fn(), disconnect: vi.fn(), start, stop }; }
  });
  const props = { label: "awaiting acceptance", announcement: "Incoming order", announcementAudio:"/incoming-order.wav", priorityPending:true };
  const view = render(<OrderAlertSound {...props} pending={1}/>);
  try {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enable order alert sound" })); });
    expect(fetch).toHaveBeenCalledWith("/incoming-order.wav", expect.anything());
    expect(start).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();
    view.rerender(<OrderAlertSound {...props} pending={0}/>);
    expect(stop).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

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

it("plays the loud food-ready alert after app mute and stops when the ready count clears", async () => {
  vi.useFakeTimers();
  const speak = vi.fn();
  const volume = vi.fn();
  vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
  vi.stubGlobal("AudioContext", class {
    state = "running";
    close = vi.fn();
    resume = vi.fn();
    createOscillator() {
      return { frequency: { setValueAtTime: vi.fn() }, connect: () => ({ connect: vi.fn() }), start: vi.fn(), stop: vi.fn() };
    }
    createGain() {
      return { gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: volume, exponentialRampToValueAtTime: vi.fn() } };
    }
  });
  const view = render(<OrderAlertSound pending={0} label="orders"/>);
  try {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enable order alert sound" })); });
    fireEvent.click(screen.getByRole("button", { name: "Mute order alerts" }));
    view.rerender(<OrderAlertSound pending={0} label="" ready={1} priorityReady/>);
    expect(speak.mock.lastCall?.[0].text).toBe("Food is ready");
    expect(volume.mock.lastCall?.[0]).toBe(.75);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(speak).toHaveBeenCalledTimes(2);
    view.rerender(<OrderAlertSound pending={0} label="" ready={0} priorityReady/>);
    act(() => { vi.advanceTimersByTime(10000); });
    expect(speak).toHaveBeenCalledTimes(2);

    view.rerender(<OrderAlertSound pending={1} pendingKey="ticket-a" label="awaiting acceptance" announcement="Incoming order" priorityPending/>);
    expect(speak.mock.lastCall?.[0].text).toBe("Incoming order");
    expect(screen.getByText("Alert sound on")).toBeTruthy();
    expect(speak).toHaveBeenCalledTimes(3);
    view.rerender(<OrderAlertSound pending={1} pendingKey="ticket-b" label="awaiting acceptance" announcement="Incoming order" priorityPending/>);
    expect(speak).toHaveBeenCalledTimes(4);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(speak).toHaveBeenCalledTimes(5);
    view.rerender(<OrderAlertSound pending={0} pendingKey="" label="awaiting acceptance" announcement="Incoming order" priorityPending/>);
    act(() => { vi.advanceTimersByTime(10000); });
    expect(speak).toHaveBeenCalledTimes(5);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
