import { expect, it, vi } from "vitest";
import { randomStayPin, stayPin } from "./room-service-stay-pin";

it("allocates distinct random four-digit PINs for active stays", () => {
  vi.stubEnv("AUTH_SECRET", "room-service-pin-unique-test-secret");
  try {
    const used = new Set<string>();
    for (let room = 101; room <= 119; room++) {
      const id = `stay-room-${room}`;
      const { pin, nonce } = randomStayPin(id, used);
      expect(pin).toMatch(/^\d{4}$/);
      expect(used.has(pin)).toBe(false);
      expect(stayPin({ id, roomServicePinNonce: nonce })).toBe(pin);
      used.add(pin);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
