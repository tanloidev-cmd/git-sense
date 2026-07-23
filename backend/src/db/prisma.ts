/**
 * Singleton PrismaClient. Re-used across the backend to avoid exhausting
 * SQLite connections, with light query logging in debug mode.
 */
import { PrismaClient } from '@prisma/client';
import { createLogger } from '../config/logger.js';

const log = createLogger('db');

const globalForPrisma = globalThis as typeof globalThis & {
  __gitSensePrisma?: PrismaClient;
};

export const prisma: PrismaClient =
  globalForPrisma.__gitSensePrisma ??
  new PrismaClient({
    log: process.env.LOG_LEVEL === 'debug' ? ['query', 'error', 'warn'] : ['error', 'warn'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__gitSensePrisma = prisma;
}

export async function disconnect(): Promise<void> {
  await prisma.$disconnect().catch((e) => log.warn('prisma disconnect error', { err: e.message }));
}
