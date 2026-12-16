import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as typeof globalThis & { prisma?: PrismaClient };
const databaseUrl = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;

if (databaseUrl) {
  const serverless = process.env.VERCEL === "1";
  const sharedSupabasePooler = databaseUrl.hostname.endsWith(".pooler.supabase.com");
  // Only the app runtime uses transaction pooling. Prisma CLI still reads DATABASE_URL directly.
  if (serverless && sharedSupabasePooler && ["", "5432", "6543"].includes(databaseUrl.port)) {
    databaseUrl.port = "6543";
    databaseUrl.searchParams.set("pgbouncer", "true");
  }
  if (!databaseUrl.searchParams.has("connection_limit")) {
    databaseUrl.searchParams.set("connection_limit", serverless ? "2" : "10");
  }
}

// Use Node's TLS stack for local Windows development.
const useWindowsAdapter = process.platform === "win32" && process.env.NODE_ENV === "development";
export const prisma = globalForPrisma.prisma ?? (databaseUrl && useWindowsAdapter
  ? new PrismaClient({ adapter: new PrismaPg({
    connectionString: databaseUrl.toString(), max: 2, connectionTimeoutMillis: 15000, idleTimeoutMillis: 120000,
  }) })
  : new PrismaClient(databaseUrl ? { datasourceUrl: databaseUrl.toString() } : undefined));
globalForPrisma.prisma = prisma;
