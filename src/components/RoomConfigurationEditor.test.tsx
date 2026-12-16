// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RoomConfigurationEditor } from "./RoomConfigurationEditor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./SuiteAssignment", () => ({ SuiteAssignment: () => null }));

it("locks each section after a successful save and unlocks it for editing", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ rooms: [{ number: "101", typeName: "Executive" }],
      roomTypes: ["Executive", "Suite"], ratesMinor: { Executive: 2000000, Suite: 5000000 } }))
    .mockResolvedValueOnce(Response.json({ error: "Save failed" }, { status: 500 }))
    .mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
  vi.stubGlobal("fetch", fetchMock);
  try {
    render(<RoomConfigurationEditor/>);
    const rate = await screen.findByRole("spinbutton", { name: /Executive/ }) as HTMLInputElement;
    const type = screen.getByRole("combobox", { name: "Room 101 type" }) as HTMLSelectElement;
    expect(rate.readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Save nightly rates" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit nightly rates" }));
    fireEvent.change(rate, { target: { value: "23000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save nightly rates" }));
    await screen.findByText("Save failed");
    expect(rate.readOnly).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Save nightly rates" }));
    const editRates = await screen.findByRole("button", { name: "Edit nightly rates" });
    expect(rate.readOnly).toBe(true);
    expect(rate.value).toBe("23000");
    expect(type.disabled).toBe(true);
    fireEvent.click(editRates);
    expect(rate.readOnly).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Edit room types" }));
    fireEvent.change(type, { target: { value: "Suite" } });
    fireEvent.click(screen.getByRole("button", { name: "Save room types" }));
    const editTypes = await screen.findByRole("button", { name: "Edit room types" });
    expect(type.disabled).toBe(true);
    expect(type.value).toBe("Suite");
    fireEvent.click(editTypes);
    expect(type.disabled).toBe(false);
    fireEvent.change(type, { target: { value: "__new_room_type__" } });
    fireEvent.change(screen.getByLabelText("New type for Room 101"), { target: { value: "Deluxe" } });
    fireEvent.change(screen.getByLabelText("Initial nightly rate (₦)"), { target: { value: "30000" } });
    fireEvent.click(screen.getByRole("button", { name: "Use room type" }));
    expect(type.value).toBe("Deluxe");
    fireEvent.click(screen.getByRole("button", { name: "Save room types" }));
    await screen.findByRole("button", { name: "Edit room types" });
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({
      rooms: [{ number: "101", typeName: "Deluxe" }],
      customTypes: [{ name: "Deluxe", rateMinor: 3000000 }],
    });
    expect((screen.getByRole("spinbutton", { name: /Deluxe/ }) as HTMLInputElement).value).toBe("30000");
  } finally {
    vi.unstubAllGlobals();
  }
});
