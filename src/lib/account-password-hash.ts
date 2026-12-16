import { createHash } from "node:crypto";
import { compare, hash } from "bcryptjs";

const prefix = "sha256-bcrypt:";
const digest = (password: string) => createHash("sha256").update(password).digest("base64");

export async function hashOwnerPassword(password: string) {
  return prefix + await hash(digest(password), 12);
}

export function compareAccountPassword(password: string, storedHash: string) {
  return storedHash.startsWith(prefix)
    ? compare(digest(password), storedHash.slice(prefix.length))
    : compare(password, storedHash);
}
