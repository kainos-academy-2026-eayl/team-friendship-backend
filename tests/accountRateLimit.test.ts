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

test.each(cases)(
  '$path counts invalid requests with an email before validation',
  async ({ path, emailField, limit }) => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = createApp().listen(0, '127.0.0.1');
    onTestFinished(async () => {
      warning.mockRestore();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    });
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');

    const post = (body: object) =>
      fetch(`http://127.0.0.1:${address.port}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    for (const email of [undefined, '', '  ', 123]) {
      assert.equal((await post({ [emailField]: email })).status, 400);
    }

    for (let attempt = 0; attempt < limit; attempt++) {
      assert.equal((await post({ [emailField]: 'invalid-email' })).status, 400);
    }
    const blocked = await post({ [emailField]: ' INVALID-EMAIL ' });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.equal((await post({ [emailField]: '' })).status, 400);
  },
);

test('account limits are independent across endpoints and app instances', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const servers = [
    createApp().listen(0, '127.0.0.1'),
    createApp().listen(0, '127.0.0.1'),
  ];
  onTestFinished(async () => {
    warning.mockRestore();
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          }),
      ),
    );
  });
  await Promise.all(servers.map((server) => once(server, 'listening')));

  const post = (index: number, path: string, body: object) => {
    const address = servers[index]?.address();
    assert.ok(address && typeof address !== 'string');
    return fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  };

  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal(
      (await post(0, '/register', { customerEmail: 'invalid-email' })).status,
      400,
    );
  }
  assert.equal(
    (await post(0, '/register', { customerEmail: 'invalid-email' })).status,
    429,
  );
  assert.equal(
    (await post(0, '/forgot-password', { email: 'invalid-email' })).status,
    400,
  );
  assert.equal(
    (await post(0, '/reset-password', { email: 'invalid-email' })).status,
    400,
  );
  assert.equal(
    (await post(1, '/register', { customerEmail: 'invalid-email' })).status,
    400,
  );
});
