import "server-only";
import { createHmac } from "node:crypto";
import { compare, hash } from "bcryptjs";

export const fourDigitPin = /^\d{4}$/;

function pepper() {
  const value = process.env.STAFF_PIN_PEPPER ?? process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("STAFF_PIN_PEPPER_NOT_CONFIGURED");
  return value;
}

function protectedPin(userId: string, pin: string) {
  if (!fourDigitPin.test(pin)) throw new Error("INVALID_STAFF_PIN");
  return createHmac("sha256", pepper()).update(`${userId}:${pin}`, "utf8").digest("base64url");
}

export async function hashStaffTransactionPin(userId: string, pin: string) {
  return hash(protectedPin(userId, pin), 12);
}

export async function verifyStaffTransactionPin(userId: string, pin: string, pinHash: string) {
  if (!fourDigitPin.test(pin)) return false;
  return compare(protectedPin(userId, pin), pinHash);
}
