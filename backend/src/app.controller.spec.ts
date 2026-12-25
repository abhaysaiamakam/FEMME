
import { describe, expect, it } from 'vitest';
import { AppController } from './app.controller.js';

describe('AppController', () => {
  it('should return "Hello World!"', () => {
    const appService = {
      getHello: () => 'Hello World!',
    };

    const controller = new AppController(appService as any);

    expect(controller.getHello()).toBe('Hello World!');
  });
});
