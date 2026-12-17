import { afterEach, expect, test, vi } from 'vitest';
import { createPrismaClient } from '../src/db/prisma';

const { adapterOptions } = vi.hoisted(() => ({
  adapterOptions: vi.fn(),
}));

vi.mock('@prisma/adapter-pg', () => ({
  PrismaPg: class {
    constructor(options: unknown) {
      adapterOptions(options);
    }
  },
}));

vi.mock('../src/generated/prisma/client', () => ({
  PrismaClient: class {},
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

test('Azure requires verified TLS despite conflicting URL settings', () => {
  vi.stubEnv(
    'DATABASE_URL',
    'postgresql://test.postgres.database.azure.com/app_dev?sslmode=disable&sslrootcert=untrusted.pem&schema=public',
  );

  createPrismaClient();

  expect(adapterOptions).toHaveBeenCalledWith({
    connectionString:
      'postgresql://test.postgres.database.azure.com/app_dev?schema=public',
    ssl: { rejectUnauthorized: true },
  });
});

test('local connections retain their existing settings', () => {
  const connectionString = 'postgresql://localhost/app_dev';
  vi.stubEnv('DATABASE_URL', connectionString);

  createPrismaClient();

  expect(adapterOptions).toHaveBeenCalledWith({ connectionString });
});
