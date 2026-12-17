// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { endIdlePortalSession } from "@/app/actions/auth";
import { PortalIdleSession } from "./PortalIdleSession";

vi.mock("next/navigation", () => ({ usePathname: () => "/staff/orders" }));
vi.mock("@/app/actions/auth", () => ({ endIdlePortalSession: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.mocked(endIdlePortalSession).mockImplementation(() => new Promise(() => {}));
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("hides the signed-in page and ends the session at 30 minutes", () => {
  render(<PortalIdleSession portal="staff">Active orders</PortalIdleSession>);
  act(() => vi.advanceTimersByTime(30 * 60 * 1000 - 1));
  expect(screen.getByText("Active orders")).toBeTruthy();
  expect(endIdlePortalSession).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByText("Active orders")).toBeNull();
  expect(endIdlePortalSession).toHaveBeenCalledExactlyOnceWith("staff");
});

it("keeps the original deadline when the same portal is reloaded", () => {
  const portal = render(<PortalIdleSession portal="owner">Sales</PortalIdleSession>);
  act(() => vi.advanceTimersByTime(29 * 60 * 1000));
  portal.unmount();
  render(<PortalIdleSession portal="owner">Sales</PortalIdleSession>);
  act(() => vi.advanceTimersByTime(60 * 1000));
  expect(endIdlePortalSession).toHaveBeenCalledExactlyOnceWith("owner");
});
