import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { PrismaModule } from '../database/prisma/prisma.module.js';
import { StorageMaintenanceService } from '../modules/private-storage/maintenance/storage-maintenance.service.js';
import { StorageKeys } from '../modules/private-storage/storage-keys.service.js';

/** Minimal context for the storage CLI: database and keys only (no HTTP server, queues or workers). */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule],
  providers: [StorageKeys, StorageMaintenanceService],
})
export class StorageAdminModule {}
