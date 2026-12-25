import { Controller, Get, Header, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';
import { demoEnabled } from './demo-mode.js';

/** Tells a signed-in screen whether this is a demonstration, so it can say so on every page (H0 D1). Holds nothing about anyone. */
@Controller('demo')
@UseGuards(JwtAuthGuard)
export class DemoController {
  @Get('status')
  @Header('Cache-Control', 'no-store')
  status() {
    const demonstration = demoEnabled();
    return demonstration
      ? { demonstration: true, clinicallyReviewed: false, notice: 'This is a demonstration with made-up data. Its content was approved by made-up reviewers and has not been clinically reviewed.' }
      : { demonstration: false, clinicallyReviewed: null, notice: null };
  }
}
