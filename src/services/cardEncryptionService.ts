import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const FORMAT_VERSION = 'v1';

export class CardEncryptionKeyError extends Error {
  constructor() {
    super('CARD_ENCRYPTION_KEY must be a base64-encoded 32-byte key');
    this.name = 'CardEncryptionKeyError';
  }
}

// Encrypts card data with AES-256-GCM. Stored values look like
// `v1:<iv>:<auth tag>:<ciphertext>` (base64 parts), so tampering is detected on decrypt.
export class CardEncryptionService {
  private readonly key: Buffer;

  constructor(base64Key: string | undefined) {
    const key = Buffer.from(base64Key ?? '', 'base64');
    if (key.length !== KEY_BYTES) {
      throw new CardEncryptionKeyError();
    }
    this.key = key;
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    return [
      FORMAT_VERSION,
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      ciphertext.toString('base64'),
    ].join(':');
  }

  decrypt(stored: string): string {
    const [version, iv, authTag, ciphertext] = stored.split(':');
    if (
      version !== FORMAT_VERSION ||
      iv === undefined ||
      authTag === undefined ||
      ciphertext === undefined
    ) {
      throw new Error('Unrecognised encrypted card data');
    }
    const decipher = createDecipheriv(
      ALGORITHM,
      this.key,
      Buffer.from(iv, 'base64'),
      { authTagLength: 16 },
    );
    decipher.setAuthTag(Buffer.from(authTag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }
}
