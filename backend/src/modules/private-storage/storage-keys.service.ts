import { Injectable, Logger, ServiceUnavailableException, type OnModuleInit } from '@nestjs/common';

import { EnvironmentKeyProvider } from './encryption/environment-key-provider.js';
import type { StorageKeyProvider } from './encryption/storage-key-provider.js';

/**
 * The master keys private storage uses (ADR-075). A wrong configuration stops the application.
 * With no key at all, production refuses to start; elsewhere storing and reading answer 503.
 */
@Injectable()
export class StorageKeys implements OnModuleInit {
  private readonly logger = new Logger(StorageKeys.name);
  private provider: StorageKeyProvider | null = null;

  onModuleInit(): void {
    if (this.load()) return;
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FEMME_STORAGE_MASTER_KEYS must be configured in production.');
    }
    this.logger.warn('FEMME_STORAGE_MASTER_KEYS is not configured; documents and exports cannot be stored or read.');
  }

  require(): StorageKeyProvider {
    const provider = this.load();
    if (!provider) throw new ServiceUnavailableException('Document storage is temporarily unavailable.');
    return provider;
  }

  private load(): StorageKeyProvider | null {
    this.provider ??= EnvironmentKeyProvider.fromEnvironment(process.env);
    return this.provider;
  }
}
