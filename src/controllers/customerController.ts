import type { RequestHandler } from 'express';
import {
  type CustomerRepository,
  DuplicateCustomerEmailError,
} from '../models/customerModel';
import {
  CustomerService,
  RegistrationValidationError,
} from '../services/customerService';

export function registerCustomer(
  customerRepository: CustomerRepository,
): RequestHandler {
  const customerService = new CustomerService(customerRepository);

  return async (req, res, next) => {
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
