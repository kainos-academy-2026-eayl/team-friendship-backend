import {
  type NextFunction,
  type Request,
  type Response,
  Router,
} from 'express';
import { z } from 'zod';
import {
  InsufficientStockError,
  InvalidDiscountCodeError,
  OrderNotFoundError,
  OrderProductNotFoundError,
  type OrderService,
} from '../services/orderService';

const MAX_ORDER_LINES = 50;

function positiveId(label: string) {
  return z
    .int32({ error: `${label} must be a whole number` })
    .positive({ error: `${label} must be positive` });
}

function positiveIdParam(label: string) {
  return z.coerce
    .number({ error: `${label} must be a number` })
    .pipe(positiveId(label));
}

function requiredText(label: string, maxLength: number) {
  return z
    .string({ error: `${label} must be text` })
    .trim()
    .min(1, { error: `${label} cannot be empty` })
    .max(maxLength, {
      error: `${label} cannot be longer than ${maxLength} characters`,
    });
}

function isUnexpired(expiry: string, now = new Date()): boolean {
  const [month, year] = expiry.split('/').map(Number);
  // Cards are valid until the end of their expiry month.
  return new Date(2000 + (year ?? 0), month ?? 0, 1) > now;
}

// Error messages never echo the submitted card values.
export const cardDetailsSchema = z.object({
  cardNumber: z
    .string({ error: 'Card number must be text' })
    .transform((value) => value.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^\d{16}$/, 'Card number must be 16 digits')),
  expiryDate: z
    .string({ error: 'Expiry date must be text' })
    .trim()
    .regex(/^(0[1-9]|1[0-2])\/\d{2}$/, 'Expiry date must be MM/YY')
    .refine(isUnexpired, 'Card has expired'),
});

export const createOrderSchema = z
  .object({
    customerID: positiveId('Customer id'),
    // Optional alternative delivery address; the customer's saved address is used when omitted.
    address: requiredText('Address', 255).optional(),
    postcode: requiredText('Postcode', 10).optional(),
    discountCode: requiredText('Discount code', 50).optional(),
    payment: cardDetailsSchema,
    orderServices: z
      .array(
        z.object({
          productID: positiveId('Product id'),
          quantity: positiveId('Quantity'),
        }),
      )
      .min(1, { error: 'Order must contain at least one product' })
      .max(MAX_ORDER_LINES, {
        error: `Order cannot contain more than ${MAX_ORDER_LINES} products`,
      })
      .refine(
        (items) =>
          new Set(items.map((item) => item.productID)).size === items.length,
        { error: 'Each product may only appear once per order' },
      ),
  })
  .refine(
    (body) => (body.address === undefined) === (body.postcode === undefined),
    {
      error: 'Address and postcode must be provided together',
      path: ['address'],
    },
  );

export const orderIdSchema = z.object({ id: positiveIdParam('Order id') });
export const userIdSchema = z.object({ id: positiveIdParam('User id') });

type OrderServiceContract = Pick<
  OrderService,
  'createOrder' | 'getOrderForCustomer' | 'listOrdersForCustomer'
>;

function validationError(res: Response, message: string, error: z.ZodError) {
  res.status(400).json({
    error: message,
    details: z.flattenError(error),
  });
}

// Defensive check in case the router is mounted without the auth middleware.
function authenticatedCustomer(res: Response): number | undefined {
  const principal = res.locals.principal;
  if (principal?.type !== 'customer') {
    res.status(401).json({ error: 'Authentication required' });
    return undefined;
  }
  return principal.id;
}

function forbidden(res: Response): void {
  res.status(403).json({ error: 'You can only access your own orders' });
}

export class OrderController {
  constructor(private readonly service: OrderServiceContract) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const customerId = authenticatedCustomer(res);
    if (customerId === undefined) return;

    const result = createOrderSchema.safeParse(req.body);
    if (!result.success) {
      validationError(res, 'Invalid order request', result.error);
      return;
    }
    if (result.data.customerID !== customerId) {
      forbidden(res);
      return;
    }

    const { address, postcode, discountCode, orderServices, payment } =
      result.data;
    const deliveryAddress =
      address !== undefined && postcode !== undefined
        ? { address, postcode }
        : undefined;

    const order = await this.service.createOrder(
      customerId,
      orderServices,
      payment,
      deliveryAddress,
      discountCode,
    );
    res.status(201).location(`/orders/${order.orderID}`).json({ order });
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const customerId = authenticatedCustomer(res);
    if (customerId === undefined) return;

    const result = orderIdSchema.safeParse(req.params);
    if (!result.success) {
      validationError(res, 'Invalid order request', result.error);
      return;
    }

    const order = await this.service.getOrderForCustomer(
      result.data.id,
      customerId,
    );
    res.status(200).json({ order });
  };

  listForUser = async (req: Request, res: Response): Promise<void> => {
    const customerId = authenticatedCustomer(res);
    if (customerId === undefined) return;

    const result = userIdSchema.safeParse(req.params);
    if (!result.success) {
      validationError(res, 'Invalid user request', result.error);
      return;
    }
    if (result.data.id !== customerId) {
      forbidden(res);
      return;
    }

    const orders = await this.service.listOrdersForCustomer(customerId);
    res.status(200).json({ orders });
  };

  router(): Router {
    const router = Router();

    router.post('/orders', this.create);
    router.get('/orders/:id', this.getById);
    router.get('/users/:id/orders', this.listForUser);

    // Express 5 forwards rejected promises from async handlers to this error handler.
    router.use(
      (error: unknown, _req: Request, res: Response, next: NextFunction) => {
        if (res.headersSent) {
          next(error);
          return;
        }
        if (error instanceof OrderNotFoundError) {
          res.status(404).json({ error: error.message });
          return;
        }
        if (error instanceof OrderProductNotFoundError) {
          res
            .status(400)
            .json({ error: error.message, productID: error.productID });
          return;
        }
        if (error instanceof InsufficientStockError) {
          res
            .status(409)
            .json({ error: error.message, productID: error.productID });
          return;
        }
        if (error instanceof InvalidDiscountCodeError) {
          res.status(400).json({ error: error.message });
          return;
        }
        console.error('Unexpected order error', error);
        res.status(500).json({ error: 'Internal server error' });
      },
    );

    return router;
  }
}
