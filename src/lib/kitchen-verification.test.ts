import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeJwt } from "jose";

vi.mock("server-only", () => ({}));

import { issueKitchenVerification, verifyKitchenVerification } from "./kitchen-verification";

describe("Kitchen Station employee proof", () => {
  beforeEach(() => {
    process.env.AUTH_SECRET = "test-secret-at-least-thirty-two-characters-long";
  });

  it("binds the proof to employee, station, property, device and PIN version", async () => {
    const token = await issueKitchenVerification({
      employeeId: "cook-1",
      stationAccountId: "station-1",
      propertyId: "hotel-1",
      deviceId: "kitchen-device",
      pinVersion: 4,
    });
    const payload = decodeJwt(token);
    expect(payload).toMatchObject({
      purpose: "KITCHEN_STATION",
      employeeId: "cook-1",
      stationAccountId: "station-1",
      propertyId: "hotel-1",
      deviceId: "kitchen-device",
      pinVersion: 4,
      jti: expect.any(String),
    });
    expect(payload.exp! - payload.iat!).toBe(300);
    await expect(verifyKitchenVerification(token, {
      stationAccountId: "station-1",
      propertyId: "hotel-1",
      deviceId: "kitchen-device",
    })).resolves.toMatchObject({
      employeeId: "cook-1",
      stationAccountId: "station-1",
      propertyId: "hotel-1",
      deviceId: "kitchen-device",
      pinVersion: 4,
      verificationId: expect.any(String),
    });
  });

  it("rejects another station, property or device", async () => {
    const token = await issueKitchenVerification({
      employeeId: "cook-1",
      stationAccountId: "station-1",
      propertyId: "hotel-1",
      deviceId: "kitchen-device",
      pinVersion: 1,
    });
    await expect(verifyKitchenVerification(token, { stationAccountId: "station-2", propertyId: "hotel-1", deviceId: "kitchen-device" })).rejects.toThrow("KITCHEN_VERIFICATION_REQUIRED");
    await expect(verifyKitchenVerification(token, { stationAccountId: "station-1", propertyId: "hotel-2", deviceId: "kitchen-device" })).rejects.toThrow("KITCHEN_VERIFICATION_REQUIRED");
    await expect(verifyKitchenVerification(token, { stationAccountId: "station-1", propertyId: "hotel-1", deviceId: "other-device" })).rejects.toThrow("KITCHEN_VERIFICATION_REQUIRED");
  });
});
