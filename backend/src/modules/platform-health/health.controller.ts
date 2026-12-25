import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { ReadinessService } from './readiness.service.js';

/**
 * Public, unauthenticated probes. Responses carry only coarse states
 * (no hostnames, versions, error messages or timings).
 */
// Orchestrator probes must never be rate limited.
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly readiness: ReadinessService,
  ) {}

  /** Liveness: the process is up and serving HTTP. Checks no dependencies. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /**
   * Readiness: 200 when all required dependencies are up ("ok", or
   * "degraded" when only the intelligence service is down); 503 otherwise.
   */
  @Get('ready')
  async ready(@Res({ passthrough: true }) response: Response) {
    const report = await this.readiness.check();

    if (report.status === 'unavailable') {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return report;
  }

  /**
   * Legacy database-only health check, kept with its original response
   * bodies for existing consumers. Prefer /health/ready.
   */
  @Get()
  async legacy(@Res({ passthrough: true }) response: Response) {
    try {
      await this.prisma.$queryRaw`SELECT 1`;

      return {
        status: 'ok',
        database: 'connected',
        service: 'FEMME API',
        timestamp: new Date().toISOString(),
      };
    } catch {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);

      return {
        status: 'error',
        database: 'disconnected',
        service: 'FEMME API',
      };
    }
  }
}
