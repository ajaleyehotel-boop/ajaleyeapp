import "server-only";
import { jwtVerify, SignJWT } from "jose";

const purpose = "KITCHEN_STATION";
const signingKey = () => {
  if (!process.env.AUTH_SECRET) throw new Error("AUTH_SECRET_REQUIRED");
  return new TextEncoder().encode(process.env.AUTH_SECRET);
};

export type KitchenVerificationClaims = {
  employeeId: string;
  stationAccountId: string;
  propertyId: string;
  deviceId: string;
  pinVersion: number;
  verificationId: string;
};

export async function issueKitchenVerification(input: Omit<KitchenVerificationClaims, "verificationId">) {
  return new SignJWT({
    purpose,
    employeeId: input.employeeId,
    stationAccountId: input.stationAccountId,
    propertyId: input.propertyId,
    deviceId: input.deviceId,
    pinVersion: input.pinVersion,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("5m")
    .setJti(crypto.randomUUID())
    .sign(signingKey());
}

export async function verifyKitchenVerification(
  token: string,
  expected: Pick<KitchenVerificationClaims, "stationAccountId" | "propertyId" | "deviceId">,
): Promise<KitchenVerificationClaims> {
  const { payload } = await jwtVerify(token, signingKey(), { algorithms: ["HS256"] });
  if (
    payload.purpose !== purpose ||
    payload.stationAccountId !== expected.stationAccountId ||
    payload.propertyId !== expected.propertyId ||
    payload.deviceId !== expected.deviceId ||
    typeof payload.employeeId !== "string" || !payload.employeeId ||
    typeof payload.pinVersion !== "number" || !Number.isSafeInteger(payload.pinVersion) || payload.pinVersion < 0 ||
    typeof payload.jti !== "string" || !payload.jti
  ) throw new Error("KITCHEN_VERIFICATION_REQUIRED");
  return {
    employeeId: payload.employeeId,
    stationAccountId: expected.stationAccountId,
    propertyId: expected.propertyId,
    deviceId: expected.deviceId,
    pinVersion: payload.pinVersion,
    verificationId: payload.jti,
  };
}
