import assert from 'node:assert/strict';
import { once } from 'node:events';
import { onTestFinished, test, vi } from 'vitest';
import { createApp } from '../src/app';

const { hash, sendEmail } = vi.hoisted(() => ({
  hash: vi.fn(async () => 'password-hash'),
  sendEmail: vi.fn(async () => {}),
}));

vi.mock('argon2', () => ({ default: { hash } }));
vi.mock('../src/services/emailService', () => ({ sendEmail }));

const registration = {
  customerForename: 'Ada',
  customerSurname: 'Lovelace',
  address: '12 Analytical Engine Way',
  postcode: 'N1 1AA',
  customerEmail: 'ada@example.com',
  customerPhone: '01234567890',
  password: 'a secure password',
  confirmPassword: 'a secure password',
};

const cases = [
  {
    path: '/register',
    emailField: 'customerEmail',
    body: registration,
    limit: 5,
    success: 201,
  },
  {
    path: '/forgot-password',
    emailField: 'email',
    body: { email: 'ada@example.com' },
    limit: 3,
    success: 200,
  },
  {
    path: '/reset-password',
    emailField: 'email',
    body: {
      email: 'ada@example.com',
      token: 'reset-token',
      password: 'a secure password',
    },
    limit: 5,
    success: 200,
  },
];

test.each(cases)(
  '$path limits each account and resets after one minute',
  async ({ path, emailField, body, limit, success }) => {
    vi.clearAllMocks();
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const create = vi.fn(async (customer) => ({
      ...customer,
      customerID: 1,
    }));
    const createResetToken = vi.fn(async (email: string) => email);
    const resetPassword = vi.fn(async () => true);
    const server = createApp(
      { create },
      { createResetToken, resetPassword },
    ).listen(0, '127.0.0.1');
    onTestFinished(async () => {
      clock.mockRestore();
      warning.mockRestore();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    });
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const post = (payload: object, forwardedFor = '192.0.2.1') =>
      fetch(`http://127.0.0.1:${address.port}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': forwardedFor,
        },
        body: JSON.stringify(payload),
      });

    for (let attempt = 0; attempt < limit; attempt++) {
      const response = await post(body);
      assert.equal(response.status, success);
    }

    const callsBefore = {
      create: create.mock.calls.length,
      createResetToken: createResetToken.mock.calls.length,
      resetPassword: resetPassword.mock.calls.length,
      hash: hash.mock.calls.length,
      sendEmail: sendEmail.mock.calls.length,
    };
    const blocked = await post(
      { ...body, [emailField]: ' ADA@EXAMPLE.COM ' },
      '192.0.2.2',
    );
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get('retry-after'), '60');
    assert.deepEqual(await blocked.json(), {
      error: 'Too many requests. Please try again later.',
    });
    assert.equal(create.mock.calls.length, callsBefore.create);
    assert.equal(
      createResetToken.mock.calls.length,
      callsBefore.createResetToken,
    );
    assert.equal(resetPassword.mock.calls.length, callsBefore.resetPassword);
    assert.equal(hash.mock.calls.length, callsBefore.hash);
    assert.equal(sendEmail.mock.calls.length, callsBefore.sendEmail);
    assert.deepEqual(warning.mock.calls, [
      ['Account rate limit exceeded', { endpoint: path }],
    ]);

    assert.equal(
      (await post({ ...body, [emailField]: 'other@example.com' })).status,
      success,
    );
    now += 59_000;
    const stillBlocked = await post(body);
    assert.equal(stillBlocked.status, 429);
    assert.equal(stillBlocked.headers.get('retry-after'), '1');
    now += 1_000;
    assert.equal((await post(body)).status, success);
  },
);
