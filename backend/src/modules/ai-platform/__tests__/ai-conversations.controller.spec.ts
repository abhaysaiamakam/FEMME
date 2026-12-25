import { describe, expect, it } from 'vitest';

import { AiConversationsController } from '../ai-conversations.controller.js';

describe('what her AI routes say to the browser (M13.1)', () => {
  it('never lets a conversation, a setting or a list be cached', () => {
    for (const name of ['getSettings', 'updateSettings', 'list', 'get', 'remove', 'listMemory', 'addMemory', 'changeMemory', 'removeMemory', 'clearMemory'] as const) {
      const handler = Object.getOwnPropertyDescriptor(AiConversationsController.prototype, name)!.value as () => void;
      const headers = Reflect.getMetadata('__headers__', handler) as Array<{ name: string; value: string }> | undefined;
      expect(headers, name).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
    }
  });
});
