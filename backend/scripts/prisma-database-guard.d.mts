export declare const APPROVAL_VARIABLE: string;
export declare const APPROVED_DATABASE_COMMANDS: readonly string[];
export declare function isTestDatabase(name: string): boolean;
export declare function prismaCommand(argv: readonly string[]): { name: string; needsDatabase: boolean };
export declare function guardPrismaDatabase(options?: {
  argv?: readonly string[];
  env?: Record<string, string | undefined>;
}): string | undefined;
