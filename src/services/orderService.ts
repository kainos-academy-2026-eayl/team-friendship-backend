import { randomBytes } from 'node:crypto';
import type { Discount } from '../models/discountModel';
import type {
  CardDetails,
  DeliveryAddress,
  OrderItem,
} from '../models/orderModel';
import type { DiscountCodeRepository } from '../repositories/discountCodeRepository';
import type {
  OrderRepository,
  OrderWithServices,
} from '../repositories/orderRepository';
import type { CardEncryptionService } from './cardEncryptionService';

// There is no payment provider yet, so a validated card is treated as a successful payment.
export const PAYMENT_STATUS_SUCCEEDED = 'succeeded';

export function generatePaymentReference(): string {
  return `PAY-${randomBytes(8).toString('hex').toUpperCase()}`;
}

export class OrderNotFoundError extends Error {
  constructor(orderID: number) {
    super(`Order ${orderID} not found`);
    this.name = 'OrderNotFoundError';
  }
}

export class OrderProductNotFoundError extends Error {
  constructor(readonly productID: number) {
    super(`Product ${productID} not found`);
    this.name = 'OrderProductNotFoundError';
  }
}

export class InsufficientStockError extends Error {
  constructor(readonly productID: number) {
    super(`Not enough stock for product ${productID}`);
    this.name = 'InsufficientStockError';
  }
}

type OrderRepositoryContract = Pick<
  OrderRepository,
  'create' | 'findById' | 'findByCustomerId'
>;
type DiscountLookup = Pick<DiscountCodeRepository, 'findUsableByCode'>;
type CardEncryptor = Pick<CardEncryptionService, 'encrypt'>;

export class InvalidDiscountCodeError extends Error {
  constructor() {
    super('Invalid discount code');
    this.name = 'InvalidDiscountCodeError';
  }
}

export class OrderService {
  constructor(
    private readonly repository: OrderRepositoryContract,
    private readonly discounts: DiscountLookup,
    private readonly cards: CardEncryptor,
  ) {}

  async createOrder(
    customerID: number,
    items: OrderItem[],
    card: CardDetails,
    deliveryAddress?: DeliveryAddress,
    discountCode?: string,
  ): Promise<OrderWithServices> {
    let discount: Discount | undefined;
    if (discountCode !== undefined) {
      discount =
        (await this.discounts.findUsableByCode(discountCode)) ?? undefined;
      if (!discount) {
        throw new InvalidDiscountCodeError();
      }
    }
    const payment = {
      paymentReference: generatePaymentReference(),
      status: PAYMENT_STATUS_SUCCEEDED,
      cardNumberEncrypted: this.cards.encrypt(card.cardNumber),
      cardExpiryEncrypted: this.cards.encrypt(card.expiryDate),
      cardLast4: card.cardNumber.slice(-4),
    };
    return this.repository.create(
      customerID,
      items,
      payment,
      deliveryAddress,
      discount,
    );
  }

  // Orders belonging to other customers are reported as missing so their existence is not revealed.
  async getOrderForCustomer(
    orderID: number,
    customerID: number,
  ): Promise<OrderWithServices> {
    const order = await this.repository.findById(orderID);
    if (!order || order.customerID !== customerID) {
      throw new OrderNotFoundError(orderID);
    }
    return order;
  }

  listOrdersForCustomer(customerID: number): Promise<OrderWithServices[]> {
    return this.repository.findByCustomerId(customerID);
  }
}
