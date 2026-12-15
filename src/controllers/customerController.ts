import type { RequestHandler } from 'express';
import {
  type CustomerRepository,
  DuplicateCustomerEmailError,
} from '../models/customerModel';
import {
  CustomerService,
  RegistrationValidationError,
} from '../services/customerService';
import { LoginAttemptLimiter } from '../services/loginAttemptLimiter';
import { checkAccountRateLimit } from './accountRateLimit';

export function registerCustomer(
  customerRepository: CustomerRepository,
): RequestHandler {
  const customerService = new CustomerService(customerRepository);
  const limiter = new LoginAttemptLimiter(5, 60_000);

  return async (req, res, next) => {
    if (
      !checkAccountRateLimit(req.body?.customerEmail, '/register', limiter, res)
    ) {
      return;
    }

    try {
      const customer = await customerService.register(req.body);
      res
        .status(201)
        .json({ message: 'Account created successfully.', customer });
    } catch (error) {
      // Generic message so responses do not reveal whether an email is registered.
      if (error instanceof DuplicateCustomerEmailError) {
        res.status(400).json({ message: 'Invalid email or password.' });
        return;
      }
      if (error instanceof RegistrationValidationError) {
        res.status(400).json({ message: error.message });
        return;
      }

      next(error);
    }
  };
}
