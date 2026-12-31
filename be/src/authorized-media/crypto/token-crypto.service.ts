import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import type { EnvConfig } from '../../config/env.schema.js';

const KEY_LENGTH_BYTES = 32;
const IV_LENGTH_BYTES = 12;
const VERSION_PREFIX = 'v1';

@Injectable()
export class TokenCryptoService {
  private readonly logger = new Logger(TokenCryptoService.name);
  private readonly encryptionKey: Buffer;

  constructor(configService: ConfigService<EnvConfig, true>) {
    const rawKey = configService.get<string>('TOKEN_ENCRYPTION_KEY') ?? '';
    const nodeEnv = configService.get<string>('NODE_ENV');
    this.encryptionKey = this.deriveKey(rawKey.trim(), nodeEnv);
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_LENGTH_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    return [
      VERSION_PREFIX,
      iv.toString('base64'),
      tag.toString('base64'),
      encrypted.toString('base64'),
    ].join(':');
  }

  decrypt(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
      throw new Error('Unsupported encrypted token format');
    }

    const iv = Buffer.from(parts[1] ?? '', 'base64');
    const tag = Buffer.from(parts[2] ?? '', 'base64');
    const ciphertext = Buffer.from(parts[3] ?? '', 'base64');

    if (iv.length !== IV_LENGTH_BYTES || tag.length !== 16) {
      throw new Error('Invalid encrypted token parameters');
    }

    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  private deriveKey(rawKey: string, nodeEnv: string): Buffer {
    if (!rawKey) {
      if (nodeEnv === 'production') {
        throw new Error(
          'TOKEN_ENCRYPTION_KEY is required in production to encrypt OAuth tokens',
        );
      }
      if (nodeEnv !== 'test') {
        this.logger.warn(
          'TOKEN_ENCRYPTION_KEY not set; using ephemeral in-memory AES-256 key for development',
        );
      }
      return randomBytes(KEY_LENGTH_BYTES);
    }

    if (/^[0-9a-f]{64}$/i.test(rawKey)) {
      return Buffer.from(rawKey, 'hex');
    }

    const base64Buf = Buffer.from(rawKey, 'base64');
    if (base64Buf.length === KEY_LENGTH_BYTES) {
      return base64Buf;
    }

    return createHash('sha256').update(rawKey, 'utf8').digest();
  }
}
