import argon2 from 'argon2';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Customer, Staff } from '../../src/generated/prisma/client';
import { LoginAttemptLimiter } from '../../src/services/loginAttemptLimiter';
import {
  INVALID_CREDENTIALS_MESSAGE,
  InvalidCredentialsError,
  LoginService,
} from '../../src/services/loginService';

const PASSWORD = 'Password123!';
let customer: Customer;
let staff: Staff;

function createService(
  found: Customer | null,
  foundStaff: Staff | null = null,
) {
  let lookups = 0;
  const service = new LoginService({
    findCustomerByEmail: async () => {
      lookups += 1;
      return found;
    },
    findStaffByEmail: async () => foundStaff,
  });
  return { service, lookups: () => lookups };
}

beforeAll(async () => {
  customer = {
    customerID: 1,
    customerForename: 'Ada',
    customerSurname: 'Lovelace',
    address: '1 Test Street',
    postcode: 'BT1 1AA',
    customerEmail: 'ada@example.com',
    customerPhone: '07123456789',
    customerPassword: await argon2.hash(PASSWORD),
  };
  staff = {
    staffID: 2,
    staffForename: 'Grace',
    staffSurname: 'Hopper',
    staffRole: 'ADMIN',
    staffavailability: 'AVAILABLE',
    staffEmail: 'admin@example.com',
    staffPassword: await argon2.hash(PASSWORD),
  };
});

describe('LoginService.login', () => {
  test('returns customer details without the password for valid credentials', async () => {
    const result = await createService(customer).service.login(
      'ada@example.com',
      PASSWORD,
    );

    expect(result.customer).not.toHaveProperty('customerPassword');
    expect(result).toMatchObject({
      principal: { type: 'customer', id: 1 },
      customer: {
        customerID: 1,
        customerEmail: 'ada@example.com',
        role: 'customer',
      },
    });
  });

  test('authenticates staff and returns their role without exposing the password', async () => {
    const result = await createService(customer, staff).service.login(
      'admin@example.com',
      PASSWORD,
    );

    expect(result).toMatchObject({
      principal: { type: 'staff', id: 2 },
      customer: {
        staffEmail: 'admin@example.com',
        staffRole: 'ADMIN',
        role: 'admin',
      },
    });
    expect(result.customer).not.toHaveProperty('staffPassword');
  });

  test('rejects invalid staff credentials without falling back to customer lookup', async () => {
    const { service, lookups } = createService(customer, staff);

    await expect(
      service.login('admin@example.com', 'wrong'),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(lookups()).toBe(0);
  });

  test('rejects an invalid password', async () => {
    await expect(
      createService(customer).service.login(
        'ada@example.com',
        'WrongPassword1!',
      ),
    ).rejects.toThrow(INVALID_CREDENTIALS_MESSAGE);
  });

  test('rejects a password with characters in the wrong case', async () => {
    await expect(
      createService(customer).service.login('ada@example.com', 'pASSWORD123!'),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  test('rejects an unknown email with the same message', async () => {
    await expect(
      createService(null).service.login('nobody@example.com', PASSWORD),
    ).rejects.toThrow(INVALID_CREDENTIALS_MESSAGE);
  });

  test('rejects when the stored password is not an argon2 hash', async () => {
    await expect(
      createService({ ...customer, customerPassword: PASSWORD }).service.login(
        'ada@example.com',
        PASSWORD,
      ),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });
});

describe('LoginAttemptLimiter', () => {
  test('does not refund a client attempt from an expired window', () => {
    let now = 0;
    const limiter = new LoginAttemptLimiter(5, 1000, () => now);
    const originalAttempt = limiter.consume(['client']);
    expect(originalAttempt.allowed).toBe(true);
    if (!originalAttempt.allowed) return;

    now = 1000;
    for (let i = 0; i < 5; i++) {
      const attempt = limiter.consume(['client']);
      expect(attempt.allowed).toBe(true);
    }

    limiter.refund('client', originalAttempt.reservation);

    expect(limiter.consume(['client'])).toMatchObject({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });
});
