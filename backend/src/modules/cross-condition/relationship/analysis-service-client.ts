import { Injectable } from '@nestjs/common';

import { IntelligenceClient } from '../../reproductive-analysis/intelligence-client.js';

/**
 * The cross-condition engine's own door to the intelligence service: the same client behaviour with its **own name and its
 * own circuit breaker**. It must not be registered as `IntelligenceClient` itself: two providers under one name would make
 * "the intelligence client" ambiguous for everything that asks for it (M7.2, M7.3), and a failing analysis here must not
 * stop their calls.
 */
@Injectable()
export class CrossConditionServiceClient extends IntelligenceClient {}
