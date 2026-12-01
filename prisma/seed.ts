import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.SEED_OWNER_EMAIL ?? process.env.LOCAL_OWNER_EMAIL)?.toLowerCase();
  const password = process.env.SEED_OWNER_PASSWORD;
  const encodedHash = process.env.SEED_OWNER_PASSWORD_HASH_BASE64 ?? process.env.LOCAL_OWNER_PASSWORD_HASH_BASE64;
  const existingHash = encodedHash ? Buffer.from(encodedHash, "base64").toString("utf8") : process.env.SEED_OWNER_PASSWORD_HASH ?? process.env.LOCAL_OWNER_PASSWORD_HASH;
  if (!email) throw new Error("Set SEED_OWNER_EMAIL or LOCAL_OWNER_EMAIL.");
  if (!existingHash && (!password || password.length < 12)) throw new Error("Set a password hash or a 12+ character SEED_OWNER_PASSWORD.");
  const passwordHash = existingHash ?? await hash(password!, 12);
  const property = await prisma.property.upsert({ where: { id: "ajaleye-main" }, update: {}, create: { id: "ajaleye-main", name: "Ajaleye Hotel & Suites", currency: "NGN" } });
  for (const [name, code, type] of [["Hotel", "HOTEL", "HOTEL"], ["Restaurant", "RESTAURANT", "RESTAURANT"], ["Main Bar", "BAR", "BAR"], ["Lounge", "LOUNGE", "LOUNGE"]] as const) {
    await prisma.outlet.upsert({ where: { propertyId_code: { propertyId: property.id, code } }, update: { name, type }, create: { propertyId: property.id, name, code, type } });
  }
  await prisma.user.upsert({ where: { email }, update: { passwordHash, active: true }, create: { email, name: "Ajaleye Owner", ownerId: "AJ-OWNER-001", passwordHash, role: "OWNER", propertyId: property.id, permissions: ["*"] } });
  console.log("Operational property, outlets, and owner created. No financial or transaction demo records were inserted.");
}

main().finally(() => prisma.$disconnect());
