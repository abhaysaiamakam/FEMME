import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';

import type { Request } from 'express';

import { rm } from 'node:fs/promises';
import { finalize, type Observable } from 'rxjs';

interface UploadRequest extends Request {
  file?: Express.Multer.File;
}

@Injectable()
export class StagedUploadCleanupInterceptor
  implements NestInterceptor
{
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    const request = context
      .switchToHttp()
      .getRequest<UploadRequest>();

    return next.handle().pipe(
      finalize(() => {
        const stagedPath = request.file?.path;

        if (stagedPath) {
          void rm(stagedPath, {
            force: true,
          }).catch(() => undefined);
        }
      }),
    );
  }
}