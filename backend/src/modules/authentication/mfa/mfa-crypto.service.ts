import {
  Injectable,
  Logger,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

const PAYLOAD_VERSION = 'v1';
const TAG_BYTES = 16;

interface DerivedKeys {
  encryption: Buffer;
  recoveryCodeMac: Buffer;
}

/**
 * Key material for MFA secrets (ADR-028).
 *
 * MFA_ENCRYPTION_KEY is 32 random bytes, base64-encoded. Two independent
 * subkeys are derived from it with HKDF-SHA-256:
 * - AES-256-GCM encryption of TOTP secrets, bound to the user ID as
 *   associated data so a ciphertext cannot be moved to another account;
 * - HMAC-SHA-256 for recovery-code hashes (a keyed hash, so a database
 *   leak alone does not allow offline guessing of ~50-bit codes).
 *
 * Production refuses to start without a valid key; elsewhere MFA operations
 * answer 503 until one is configured.
 */
@Injectable()
export class MfaCryptoService implements OnModuleInit {
  private readonly logger = new Logger(MfaCryptoService.name);
  private keys?: DerivedKeys;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const configured = this.tryLoadKeys();

    if (!configured && this.config.get<string>('NODE_ENV') === 'production') {
      throw new Error('MFA_ENCRYPTION_KEY must be set to 32 base64-encoded bytes in production.');
    }

    if (!configured) {
      this.logger.warn('MFA_ENCRYPTION_KEY is not configured; multi-factor authentication is unavailable.');
    }
  }

  encryptSecret(secret: Buffer, userId: string): string {
    const { encryption } = this.requireKeys();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryption, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(userId));

    const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
    const tag = cipher.getAuthTag();

    return [PAYLOAD_VERSION, iv, tag, ciphertext]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  decryptSecret(payload: string, userId: string): Buffer {
    const { encryption } = this.requireKeys();
    const [version, iv, tag, ciphertext] = payload.split('.');

    if (version !== PAYLOAD_VERSION || !iv || !tag || !ciphertext) {
      throw new Error('Unsupported MFA secret payload');
    }

    // The tag length is fixed: Node would otherwise accept a truncated tag, which is far easier to forge (M6.1 F-05).
    const tagBytes = Buffer.from(tag, 'base64url');
    if (tagBytes.length !== TAG_BYTES) throw new Error('Unsupported MFA secret payload');

    const decipher = createDecipheriv('aes-256-gcm', encryption, Buffer.from(iv, 'base64url'), { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(userId));
    decipher.setAuthTag(tagBytes);

    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]);
  }

  /** `normalisedCode` must come from normaliseRecoveryCode(). */
  hashRecoveryCode(userId: string, normalisedCode: string): string {
    const { recoveryCodeMac } = this.requireKeys();

    return createHmac('sha256', recoveryCodeMac)
      .update(`${userId}:${normalisedCode}`)
      .digest('hex');
  }

  private requireKeys(): DerivedKeys {
    if (!this.keys && !this.tryLoadKeys()) {
      throw new ServiceUnavailableException(
        'Multi-factor authentication is temporarily unavailable.',
      );
    }

    return this.keys as DerivedKeys;
  }

  private tryLoadKeys(): boolean {
    const raw = this.config.get<string>('MFA_ENCRYPTION_KEY')?.trim();

    if (!raw) {
      return false;
    }

    const master = Buffer.from(raw, 'base64');

    if (master.length !== 32) {
      throw new Error('MFA_ENCRYPTION_KEY must decode to exactly 32 bytes.');
    }

    const derive = (info: string) =>
      Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), info, 32));

    this.keys = {
      encryption: derive('femme/mfa/totp-secret/v1'),
      recoveryCodeMac: derive('femme/mfa/recovery-code/v1'),
    };

    return true;
  }
}
