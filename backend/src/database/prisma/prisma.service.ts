
import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';

import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

import { PrismaClient } from '../../generated/prisma/client.js';
import { retryDeadlock } from '../retry-deadlock.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      throw new Error('DATABASE_URL is not configured');
    }

    const pool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    super({
      adapter: new PrismaPg(pool),
    });

    this.pool = pool;

    // A transaction that states its own isolation level (sign-in, findings, exports) also decides itself when to try again.
    const once = this.$transaction.bind(this) as (work: unknown, options?: { isolationLevel?: unknown }) => Promise<unknown>;
    this.$transaction = ((work: unknown, options?: { isolationLevel?: unknown }) =>
      typeof work === 'function' && !options?.isolationLevel
        ? retryDeadlock(() => once(work, options))
        : once(work, options)) as typeof this.$transaction;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    await this.pool.end();
  }
}
