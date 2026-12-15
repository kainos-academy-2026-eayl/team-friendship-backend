import { describe, expect, test, vi } from 'vitest';
import type {
  OrderRepository,
  OrderWithServices,
} from '../../src/repositories/orderRepository';
import {
  InvalidDiscountCodeError,
  OrderNotFoundError,
  OrderService,
} from '../../src/services/orderService';

const FRIENDSHIP12 = { id: 1, code: 'FRIENDSHIP12', percentOff: 12 };
const CARD = { cardNumber: '4242424242421234', expiryDate: '12/30' };

function order(customerID: number): OrderWithServices {
  return {
    orderID: 7,
    customerID,
    dateCreated: new Date('2026-11-04T12:00:00Z'),
    status: 'pending',
    address: '123 Town Street',
    postcode: 'BT16 AAA',
    discountCode: null,
    discountAmount: 0,
    discountCodeID: null,
    orderServices: [],
    payment: null,
  };
}

function createService(found: OrderWithServices | null = order(1)) {
  const repository = {
    create: vi.fn(async (..._args: Parameters<OrderRepository['create']>) =>
      order(1),
    ),
    findById: vi.fn(async () => found),
    findByCustomerId: vi.fn(async () => [order(1)]),
  };
  const discounts = {
    findUsableByCode: vi.fn(async (code: string) =>
      code.trim().toUpperCase() === 'FRIENDSHIP12' ? FRIENDSHIP12 : null,
    ),
  };
  const cards = { encrypt: vi.fn((value: string) => `encrypted(${value})`) };
  return {
    service: new OrderService(repository, discounts, cards),
    repository,
    discounts,
    cards,
  };
}

describe('OrderService', () => {
  test('createOrder passes the customer and items to the repository', async () => {
    const { service, repository } = createService();
    const items = [{ productID: 3, quantity: 2 }];

    await expect(service.createOrder(1, items, CARD)).resolves.toEqual(
      order(1),
    );
    expect(repository.create).toHaveBeenCalledWith(
      1,
      items,
      expect.any(Object),
      undefined,
      undefined,
    );
  });

  test('createOrder passes an alternative delivery address to the repository', async () => {
    const { service, repository } = createService();
    const items = [{ productID: 3, quantity: 2 }];
    const deliveryAddress = { address: '14 Gift Lane', postcode: 'BT9 5AB' };

    await service.createOrder(1, items, CARD, deliveryAddress);
    expect(repository.create).toHaveBeenCalledWith(
      1,
      items,
      expect.any(Object),
      deliveryAddress,
      undefined,
    );
  });

  test('createOrder looks up the discount code and passes it to the repository', async () => {
    const { service, repository, discounts } = createService();
    const items = [{ productID: 3, quantity: 2 }];

    await service.createOrder(1, items, CARD, undefined, 'friendship12');
    expect(discounts.findUsableByCode).toHaveBeenCalledWith('friendship12');
    expect(repository.create).toHaveBeenCalledWith(
      1,
      items,
      expect.any(Object),
      undefined,
      FRIENDSHIP12,
    );
  });

  test('createOrder rejects an unusable discount code without creating an order', async () => {
    const { service, repository } = createService();

    await expect(
      service.createOrder(
        1,
        [{ productID: 3, quantity: 2 }],
        CARD,
        undefined,
        'NOPE',
      ),
    ).rejects.toBeInstanceOf(InvalidDiscountCodeError);
    expect(repository.create).not.toHaveBeenCalled();
  });

  test('createOrder skips the lookup when no code is given', async () => {
    const { service, discounts } = createService();

    await service.createOrder(1, [{ productID: 3, quantity: 2 }], CARD);
    expect(discounts.findUsableByCode).not.toHaveBeenCalled();
  });

  test('createOrder records a payment with encrypted card details and only the last 4 digits in plain text', async () => {
    const { service, repository } = createService();

    await service.createOrder(1, [{ productID: 3, quantity: 2 }], CARD);

    const payment = repository.create.mock.calls[0]?.[2];
    expect(payment).toEqual({
      paymentReference: expect.stringMatching(/^PAY-[0-9A-F]{16}$/),
      status: 'succeeded',
      cardNumberEncrypted: 'encrypted(4242424242421234)',
      cardExpiryEncrypted: 'encrypted(12/30)',
      cardLast4: '1234',
    });
  });

  test('createOrder gives each payment a unique reference', async () => {
    const { service, repository } = createService();

    await service.createOrder(1, [{ productID: 3, quantity: 2 }], CARD);
    await service.createOrder(1, [{ productID: 3, quantity: 2 }], CARD);

    const [first, second] = repository.create.mock.calls.map(
      (call) => call[2]?.paymentReference,
    );
    expect(first).not.toBe(second);
  });

  test('getOrderForCustomer returns an order owned by the customer', async () => {
    const { service } = createService();

    await expect(service.getOrderForCustomer(7, 1)).resolves.toEqual(order(1));
  });

  test('getOrderForCustomer throws when the order does not exist', async () => {
    const { service } = createService(null);

    await expect(service.getOrderForCustomer(7, 1)).rejects.toBeInstanceOf(
      OrderNotFoundError,
    );
  });

  test('getOrderForCustomer hides orders owned by another customer', async () => {
    const { service } = createService(order(2));

    await expect(service.getOrderForCustomer(7, 1)).rejects.toBeInstanceOf(
      OrderNotFoundError,
    );
  });

  test('listOrdersForCustomer returns the customer orders', async () => {
    const { service, repository } = createService();

    await expect(service.listOrdersForCustomer(1)).resolves.toEqual([order(1)]);
    expect(repository.findByCustomerId).toHaveBeenCalledWith(1);
  });
});
