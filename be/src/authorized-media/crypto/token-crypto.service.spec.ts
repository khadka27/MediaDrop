import { describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../config/env.schema.js';
import { TokenCryptoService } from './token-crypto.service.js';

describe('TokenCryptoService', () => {
  function createService(keyHex?: string): TokenCryptoService {
    const config = {
      get: (key: string) => {
        if (key === 'TOKEN_ENCRYPTION_KEY') {
          return keyHex ?? '';
        }
        if (key === 'NODE_ENV') {
          return 'test';
        }
        return undefined;
      },
    } as unknown as ConfigService<EnvConfig, true>;

    return new TokenCryptoService(config);
  }

  it('encrypts and decrypts OAuth tokens using AES-256-GCM without storing plaintext', () => {
    const service = createService(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    );
    const secretToken = 'vimeo_live_secret_token_987654321';

    const encryptedA = service.encrypt(secretToken);
    const encryptedB = service.encrypt(secretToken);

    expect(encryptedA).not.toContain(secretToken);
    expect(encryptedA).not.toBe(encryptedB); // Unique random IV each call
    expect(encryptedA.startsWith('v1:')).toBe(true);
    expect(service.decrypt(encryptedA)).toBe(secretToken);
    expect(service.decrypt(encryptedB)).toBe(secretToken);
  });

  it('rejects tampered ciphertext or authentication tags', () => {
    const service = createService(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    );
    const encrypted = service.encrypt('oauth-token-123');
    const parts = encrypted.split(':');
    const tamperedTag = Buffer.from(parts[2] ?? '', 'base64');
    tamperedTag[0] = (tamperedTag[0] ?? 0) ^ 0xff;
    const tampered = [
      parts[0],
      parts[1],
      tamperedTag.toString('base64'),
      parts[3],
    ].join(':');

    expect(() => service.decrypt(tampered)).toThrow();
  });
});
