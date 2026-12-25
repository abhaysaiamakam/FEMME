
import { randomUUID } from 'node:crypto';

export interface TestAccount {
  email: string;
  password: string;
}

export function createTestAccount(): TestAccount {
  return {
    email: `e2e.${randomUUID()}@femme.test`,
    password: `Femme-E2E-${randomUUID()}!`,
  };
}
