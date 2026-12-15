import { randomBytes } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import {
  CardEncryptionKeyError,
  CardEncryptionService,
} from '../../src/services/cardEncryptionService';

const key = randomBytes(32).toString('base64');

describe('CardEncryptionService', () => {
  test('encrypts so the card number is not stored in plain text and can be decrypted', () => {
    const service = new CardEncryptionService(key);

    const stored = service.encrypt('4242424242421234');

    expect(stored).toMatch(/^v1:/);
    expect(stored).not.toContain('4242424242421234');
    expect(service.decrypt(stored)).toBe('4242424242421234');
  });

  test('uses a fresh IV so the same card encrypts differently each time', () => {
    const service = new CardEncryptionService(key);

    expect(service.encrypt('4242424242421234')).not.toBe(
      service.encrypt('4242424242421234'),
    );
  });

  test('rejects tampered ciphertext', () => {
    const service = new CardEncryptionService(key);
    const [version, iv, tag, ciphertext = ''] = service
      .encrypt('4242424242421234')
      .split(':');
    const flipped = Buffer.from(ciphertext, 'base64');
    flipped[0] = (flipped[0] ?? 0) ^ 1;

    expect(() =>
      service.decrypt([version, iv, tag, flipped.toString('base64')].join(':')),
    ).toThrow();
  });

  test('cannot decrypt with a different key', () => {
    const stored = new CardEncryptionService(key).encrypt('4242424242421234');
    const other = new CardEncryptionService(randomBytes(32).toString('base64'));

    expect(() => other.decrypt(stored)).toThrow();
  });

  test.each([undefined, '', 'short', randomBytes(16).toString('base64')])(
    'rejects a missing or wrong-length key (%s)',
    (badKey) => {
      expect(() => new CardEncryptionService(badKey)).toThrow(
        CardEncryptionKeyError,
      );
    },
  );
});
