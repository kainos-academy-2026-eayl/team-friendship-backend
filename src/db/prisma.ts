import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

export function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not set');
  }

  const url = new URL(connectionString);
  const isAzure = url.hostname
    .toLowerCase()
    .endsWith('.postgres.database.azure.com');

  if (isAzure) {
    for (const parameter of [
      'ssl',
      'sslmode',
      'sslcert',
      'sslkey',
      'sslrootcert',
    ]) {
      url.searchParams.delete(parameter);
    }
  }

  const adapter = new PrismaPg({
    connectionString: isAzure ? url.toString() : connectionString,
    ...(isAzure ? { ssl: { rejectUnauthorized: true } } : {}),
  });

  return new PrismaClient({ adapter });
}
