import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { AdminController } from '../../src/controllers/adminController';
import type { AdminDashboard } from '../../src/repositories/adminRepository';

const dashboard: AdminDashboard = {
  period: 'today',
  totalOrders: 2,
  revenue: 39.98,
  currency: 'GBP',
  lowStockProducts: [
    { productID: 1, productName: 'Empty shelf', productStock: 0 },
    { productID: 2, productName: 'Almost gone', productStock: 4 },
  ],
};

const auditEntries = [
  {
    id: 3,
    occurredAt: '2026-12-14T11:30:00.000Z',
    actorEmail: 'admin@friendshop.com',
    action: 'Stock reordered',
    description: 'Added 20 units to Empty shelf (stock 0 → 20)',
  },
];

async function startServer(
  role: 'admin' | 'STAFF' | 'customer' | null = 'admin',
) {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    if (req.get('x-user-id')) {
      res.locals.principal = {
        type: req.get('x-user-type') === 'customer' ? 'customer' : 'staff',
        id: Number(req.get('x-user-id')),
      };
    }
    next();
  });

  const repository = {
    getDashboard: vi.fn(async () => dashboard),
    reorderStock: vi.fn(async (productID: number) => ({
      productID,
      productName: 'Empty shelf',
      productStock: 20,
    })),
    listAuditLog: vi.fn(async () => auditEntries),
  };
  const customers = {
    findRoleByPrincipal: vi.fn(async (principal) =>
      principal.type === 'staff' ? role : 'customer',
    ),
  };

  app.use('/admin', new AdminController(repository, customers).router());
  const server = app.listen(0, '127.0.0.1');
  onTestFinished(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    repository,
  };
}

describe('admin endpoints', () => {
  test('returns period sales totals and low-stock products to admins', async () => {
    const { baseUrl, repository } = await startServer();

    const response = await fetch(`${baseUrl}/admin/dashboard?period=week`, {
      headers: { 'x-user-id': '42', 'x-user-type': 'staff' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(repository.getDashboard).toHaveBeenCalledWith('week');
    expect(await response.json()).toEqual(dashboard);
  });

  test('rejects invalid reporting periods', async () => {
    const { baseUrl, repository } = await startServer();

    const response = await fetch(`${baseUrl}/admin/dashboard?period=year`, {
      headers: { 'x-user-id': '42', 'x-user-type': 'staff' },
    });

    expect(response.status).toBe(400);
    expect(repository.getDashboard).not.toHaveBeenCalled();
  });

  test('forbids customer accounts from accessing admin data', async () => {
    const { baseUrl, repository } = await startServer('customer');

    const response = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { 'x-user-id': '42', 'x-user-type': 'customer' },
    });

    expect(response.status).toBe(403);
    expect(repository.getDashboard).not.toHaveBeenCalled();
  });

  test('forbids customer accounts even if a matching staff admin role exists', async () => {
    const { baseUrl, repository } = await startServer('admin');

    const response = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { 'x-user-id': '42', 'x-user-type': 'customer' },
    });

    expect(response.status).toBe(403);
    expect(repository.getDashboard).not.toHaveBeenCalled();
  });

  test('forbids staff whose role is not admin', async () => {
    const { baseUrl, repository } = await startServer('STAFF');

    const response = await fetch(`${baseUrl}/admin/dashboard`, {
      headers: { 'x-user-id': '42', 'x-user-type': 'staff' },
    });

    expect(response.status).toBe(403);
    expect(repository.getDashboard).not.toHaveBeenCalled();
  });

  test('requires an authenticated customer', async () => {
    const { baseUrl, repository } = await startServer();

    const response = await fetch(`${baseUrl}/admin/dashboard`);

    expect(response.status).toBe(401);
    expect(repository.getDashboard).not.toHaveBeenCalled();
  });

  test('reorders exactly 20 units through the repository', async () => {
    const { baseUrl, repository } = await startServer();

    const response = await fetch(`${baseUrl}/admin/products/7/reorder`, {
      method: 'POST',
      headers: {
        'x-user-id': '42',
        'x-user-type': 'staff',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ quantity: 9999 }),
    });

    expect(response.status).toBe(200);
    expect(repository.reorderStock).toHaveBeenCalledWith(7, 42);
    expect(await response.json()).toEqual({
      product: {
        productID: 7,
        productName: 'Empty shelf',
        productStock: 20,
      },
    });
  });

  test('returns the admin audit log with a default limit of 20', async () => {
    const { baseUrl, repository } = await startServer();

    const response = await fetch(`${baseUrl}/admin/audit-log`, {
      headers: { 'x-user-id': '42', 'x-user-type': 'staff' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(repository.listAuditLog).toHaveBeenCalledWith(20);
    expect(await response.json()).toEqual({ entries: auditEntries });
  });

  test.each(['0', '101', '1.5', 'abc'])(
    'rejects audit log limit %s',
    async (limit) => {
      const { baseUrl, repository } = await startServer();

      const response = await fetch(
        `${baseUrl}/admin/audit-log?limit=${limit}`,
        {
          headers: { 'x-user-id': '42', 'x-user-type': 'staff' },
        },
      );

      expect(response.status).toBe(400);
      expect(repository.listAuditLog).not.toHaveBeenCalled();
    },
  );

  test('forbids non-admin staff from reading the audit log', async () => {
    const { baseUrl, repository } = await startServer('STAFF');

    const response = await fetch(`${baseUrl}/admin/audit-log`, {
      headers: { 'x-user-id': '42', 'x-user-type': 'staff' },
    });

    expect(response.status).toBe(403);
    expect(repository.listAuditLog).not.toHaveBeenCalled();
  });
});
