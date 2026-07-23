/**
 * Prisma seed. Currently a no-op placeholder so the database can be
 * initialized with `npx prisma db seed` without error. Extend this to
 * bootstrap demo repositories when the project grows.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const count = await prisma.repo.count();
  console.log(`seed: ${count} repo(s) currently tracked`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
