import { Injectable } from '@nestjs/common';

/**
 * Everything outside the database and private storage that may still hold something about an erased account: queues
 * today; caches and search indexes when they exist (DAT-024, DAT-025). A future cache must register here.
 */
export interface PurgeContext {
  userId: string;
  /** Ids of her rows that a queued job might name, read before they were removed. */
  findingIds: ReadonlySet<string>;
  exportIds: ReadonlySet<string>;
  extractionIds: ReadonlySet<string>;
}

export interface PurgeHook {
  name: string;
  purge(context: PurgeContext): Promise<void>;
}

@Injectable()
export class PurgeHookRegistry {
  private readonly hooks = new Map<string, PurgeHook>();

  register(hook: PurgeHook): void {
    if (this.hooks.has(hook.name)) throw new Error(`Purge hook ${hook.name} is already registered`);
    this.hooks.set(hook.name, hook);
  }

  names(): string[] {
    return [...this.hooks.keys()].sort((a, b) => a.localeCompare(b));
  }

  async run(context: PurgeContext): Promise<void> {
    for (const hook of this.hooks.values()) await hook.purge(context);
  }
}
