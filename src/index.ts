import 'dotenv/config';
import dotenv from 'dotenv';
import { createApp } from './app';
import { AdminController } from './controllers/adminController';
import { AuthController } from './controllers/authController';
import { BasketController } from './controllers/basketController';
import { CustomerAddressController } from './controllers/customerAddressController';
import { customerDetailsRouter } from './controllers/customerDetailsController';
import { DiscountController } from './controllers/discountController';
import { LoginController } from './controllers/loginController';
import { OrderController } from './controllers/orderController';
import { OrderHistoryController } from './controllers/orderHistoryController';
import { ProductController } from './controllers/productController';
import { createPrismaClient } from './db/prisma';
import { AdminRepository } from './repositories/adminRepository';
import { BasketRepository } from './repositories/basketRepository';
import { CustomerAddressRepository } from './repositories/customerAddressRepository';
import { CustomerDetailsRepository } from './repositories/customerDetailsRepository';
import { DiscountCodeRepository } from './repositories/discountCodeRepository';
import { LoginRepository } from './repositories/loginRepository';
import { OrderHistoryRepository } from './repositories/orderHistoryRepository';
import { OrderRepository } from './repositories/orderRepository';
import { ProductRepository } from './repositories/productRepository';
import { RefreshTokenRepository } from './repositories/refreshTokenRepository';
import { AccessTokenService } from './services/accessTokenService';
import { AuthService } from './services/authService';
import { BasketService } from './services/basketService';
import { CardEncryptionService } from './services/cardEncryptionService';
import { LoginService } from './services/loginService';
import { OrderHistoryService } from './services/orderHistoryService';
import { OrderService } from './services/orderService';
import { ProductService } from './services/productService';

if (!process.env.PORT) {
  throw new Error('PORT environment variable is not set');
}

const HOST = process.env.HOST ?? 'localhost';
const PORT = Number(process.env.PORT);

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`);
}

if (!process.env.JWT_ACCESS_SECRET) {
  throw new Error('JWT_ACCESS_SECRET environment variable is not set');
}

// Fails at startup if the key is missing or malformed, rather than on the first order.
const cardEncryption = new CardEncryptionService(
  process.env.CARD_ENCRYPTION_KEY,
);

const app = createApp();
const prisma = createPrismaClient();
const accessTokens = new AccessTokenService(process.env.JWT_ACCESS_SECRET);

// Register new controllers / middleware here!

// app.use('/', ...)
// Everything here is public and does not require authentication
const loginController = new LoginController(
  new LoginService(new LoginRepository(prisma)),
  new AuthService(accessTokens, new RefreshTokenRepository(prisma)),
);
app.use('/', loginController.router());

const loginRepository = new LoginRepository(prisma);
const authController = new AuthController(accessTokens, loginRepository);
app.use('/', authController.router());

const productController = new ProductController(
  new ProductService(new ProductRepository(prisma)),
);
app.use('/', productController.router());

// Everything below this comment requires authentication
app.use(authController.requireAuth);
app.use(customerDetailsRouter(new CustomerDetailsRepository(prisma)));

const adminController = new AdminController(
  new AdminRepository(prisma),
  loginRepository,
);
app.use('/admin', adminController.router());

const discountCodes = new DiscountCodeRepository(prisma);

const orderController = new OrderController(
  new OrderService(new OrderRepository(prisma), discountCodes, cardEncryption),
);
app.use('/', orderController.router());

const basketController = new BasketController(
  new BasketService(new BasketRepository(prisma)),
);
app.use('/', basketController.router());

const customerAddressController = new CustomerAddressController(
  new CustomerAddressRepository(prisma),
);
app.use('/', customerAddressController.router());

app.use('/', new DiscountController(discountCodes).router());

// Everything below this comment requires authentication
app.use(authController.requireAuth);

//Order history, order confirmation and checkout will require auth
const orderHistoryController = new OrderHistoryController(
  new OrderHistoryService(new OrderHistoryRepository(prisma)),
);
app.use('/', orderHistoryController.router());

// Keep everything below this comment at the bottom of the file
const server = app.listen(PORT, HOST, () => {
  console.log(`Listening on http://${HOST}:${PORT}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}

//using the sendEmail function to send an email

dotenv.config();
