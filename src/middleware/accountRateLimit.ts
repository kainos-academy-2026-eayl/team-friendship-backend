import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { LoginAttemptLimiter } from '../services/loginAttemptLimiter';

export function accountRateLimit(
  endpoint: string,
  emailField: string,
  maxAttempts: number,
): RequestHandler {
  const limiter = new LoginAttemptLimiter(maxAttempts, 60_000);

  return (req, res, next) => {
    const email: unknown = req.body?.[emailField];
    if (typeof email !== 'string' || !email.trim()) {
      next();
      return;
    }

    const key = createHash('sha256')
      .update(email.trim().toLowerCase())
      .digest('hex');
    const result = limiter.consume([key]);
    if (!result.allowed) {
      console.warn('Account rate limit exceeded', { endpoint });
      res
        .set('Retry-After', String(result.retryAfterSeconds))
        .status(429)
        .json({ error: 'Too many requests. Please try again later.' });
      return;
    }

    next();
  };
}
