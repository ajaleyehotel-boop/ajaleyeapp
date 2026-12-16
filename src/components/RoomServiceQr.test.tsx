// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RoomServiceQr } from "./RoomServiceQr";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

it("shows the room QR and uses the same PNG for downloading and printing", async () => {
  const printDocument = document.implementation.createHTMLDocument();
  const create = printDocument.createElement.bind(printDocument);
  vi.spyOn(printDocument, "createElement").mockImplementation(tag => {
    const element = create(tag);
    if (element instanceof HTMLImageElement) element.decode = async () => {};
    return element;
  });
  const print = vi.fn();
  const popup = vi.spyOn(window, "open").mockReturnValue({
    document: printDocument, focus: vi.fn(), print, close: vi.fn(),
  } as unknown as Window);

  try {
    render(<RoomServiceQr roomId="room-id" roomNumber="101" qrToken={null} portal="owner"/>);
    const code = await screen.findByRole("img", { name: /scan to open room 101/i });
    const data = code.getAttribute("src");
    expect(data).toMatch(/^data:image\/png;base64,/);
    const download = screen.getByRole("link", { name: "Download QR" });
    expect(download.getAttribute("href")).toBe(data);
    expect(download.getAttribute("download")).toBe("ajaleye-room-101-qr.png");

    fireEvent.click(screen.getByRole("button", { name: "Print QR for room 101" }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    expect(printDocument.querySelector("h1")?.textContent).toBe("Ajaleye Room 101");
    expect(printDocument.querySelector("img")?.getAttribute("src")).toBe(data);
  } finally {
    popup.mockRestore();
  }
});
