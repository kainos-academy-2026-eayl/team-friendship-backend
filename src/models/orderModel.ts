export interface OrderItem {
  productID: number;
  quantity: number;
}

export interface DeliveryAddress {
  address: string;
  postcode: string;
}

// Plain-text card details from the checkout. Never persist or log these directly.
export interface CardDetails {
  cardNumber: string;
  expiryDate: string;
}

// What is stored for a payment: card data is already encrypted at this point.
export interface PaymentRecord {
  paymentReference: string;
  status: string;
  cardNumberEncrypted: string;
  cardExpiryEncrypted: string;
  cardLast4: string;
}
