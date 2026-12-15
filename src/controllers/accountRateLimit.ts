import { createHash } from 'node:crypto';
import type { Response } from 'express';
import type { LoginAttemptLimiter } from '../services/loginAttemptLimiter';

export function checkAccountRateLimit(
  email: unknown,
  endpoint: string,
  limiter: LoginAttemptLimiter,
  res: Response,
): boolean {
  if (typeof email !== 'string' || !email.trim()) return true;

  const key = createHash('sha256')
    .update(email.trim().toLowerCase())
    .digest('hex');
  const result = limiter.consume([key]);
  if (result.allowed) return true;

  console.warn('Account rate limit exceeded', { endpoint });
  res
    .set('Retry-After', String(result.retryAfterSeconds))
    .status(429)
    .json({ error: 'Too many requests. Please try again later.' });
  return false;
}
