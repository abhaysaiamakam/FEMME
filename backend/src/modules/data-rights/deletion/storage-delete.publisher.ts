import { Injectable, type OnModuleInit } from '@nestjs/common';

import { OutboxPublisherRegistry } from '../../outbox/outbox-publisher.registry.js';
import { LocalPrivateStorageService } from '../../private-storage/local-private-storage.service.js';
import { STORAGE_DELETE_EVENT } from './deletion.constants.js';

/** Removes the file of a deleted document or cancelled export, after the deletion has committed, retried until it succeeds (DAT-041). */
@Injectable()
export class StorageDeletePublisher implements OnModuleInit {
  constructor(
    private readonly publishers: OutboxPublisherRegistry,
    private readonly storage: LocalPrivateStorageService,
  ) {}

  onModuleInit(): void {
    this.publishers.register(STORAGE_DELETE_EVENT, async (event) => {
      const { shard, object, exportObject, reportObject } = event.payload;
      // a report she deleted (M9.3)
      if (typeof reportObject === 'string') return this.storage.deleteReport(`reports/${reportObject}.pdf`);
      // an export archive cancelled because it held something she has since deleted (M11.4)
      if (typeof exportObject === 'string') return this.storage.deleteExport(`exports/${exportObject}.zip`);
      if (typeof shard !== 'string' || typeof object !== 'string') throw new TypeError('A storage deletion names its object');
      await this.storage.delete(`documents/${shard}/${object}`);
    });
  }
}
