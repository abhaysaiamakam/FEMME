import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
  type PipeTransform,
  UnauthorizedException,
} from '@nestjs/common';

import type { StaffPrincipal, StaffRequest } from './staff-auth.guard.js';

/** The authenticated staff principal set by StaffAuthGuard. */
export const CurrentStaff = createParamDecorator((_data: unknown, context: ExecutionContext): StaffPrincipal => {
  const staff = context.switchToHttp().getRequest<StaffRequest>().staff;

  if (!staff) {
    throw new UnauthorizedException('Staff authentication required');
  }

  return staff;
});

/** Route identifiers are opaque CUID-style strings. */
export class IdParamPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
      throw new BadRequestException('Invalid identifier');
    }

    return value;
  }
}
