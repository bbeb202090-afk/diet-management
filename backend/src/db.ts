import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { config } from "./config";

/**
 * One PrismaClient for the whole process. In development `tsx watch` reloads
 * the module, so the client is cached on globalThis to avoid exhausting the
 * Supabase pool.
 */
const globalForPrisma = globalThis as unknown as {
  dietPrisma?: PrismaClient;
};

function buildClient(databaseUrl: string, schema: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString: databaseUrl }, { schema });
  return new PrismaClient({ adapter });
}

export const prisma =
  globalForPrisma.dietPrisma ??
  buildClient(config.databaseUrl, config.dbSchema);

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.dietPrisma = prisma;
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}
