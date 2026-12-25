import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { OnApplicationBootstrap } from '@nestjs/common';

import { isAccessPurpose } from '../access-control/constants/access-purposes.js';
import { arePermissionScopes } from '../access-control/constants/permission-scopes.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { assertRuleKey, assertRuleVersion } from '../governance/rules/rule-reference.js';
import { isServiceAnalysis, type AnalysisDefinition, type RegisteredAnalysis } from './analysis-definition.js';
import { canonicalize } from './canonical-json.js';
import { FINDING_ANALYSES, FINDING_CONTENT_CLASSES, KEY_PATTERN } from './findings.constants.js';
import { computeInputHash } from './input-hash.js';

export class AnalysisRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AnalysisRegistrationError';
  }
}

/**
 * Versioned code registry of analyses (plan §3.5, D7). It ships empty: no analysis exists until M7.2.
 * Validation happens when it is built and again at start-up, where the application refuses to start if
 * an analysis reads a rule that is not APPROVED or a golden case no longer reproduces (INT-007).
 */
@Injectable()
export class AnalysisRegistry implements OnApplicationBootstrap {
  private readonly logger = new Logger(AnalysisRegistry.name);
  private readonly byKey = new Map<string, Map<number, RegisteredAnalysis>>();

  constructor(
    private readonly rules: RuleRegistryService,
    @Optional() @Inject(FINDING_ANALYSES) analyses?: RegisteredAnalysis[],
  ) {
    for (const analysis of analyses ?? []) this.register(analysis);
  }

  register(definition: RegisteredAnalysis): void {
    AnalysisRegistry.validate(definition);
    const versions = this.byKey.get(definition.key) ?? new Map<number, RegisteredAnalysis>();
    if (versions.has(definition.version)) {
      throw new AnalysisRegistrationError(`Analysis ${definition.key}@${definition.version} is registered twice`);
    }
    versions.set(definition.version, definition);
    this.byKey.set(definition.key, versions);
  }

  get size(): number {
    return [...this.byKey.values()].reduce((total, versions) => total + versions.size, 0);
  }

  all(): RegisteredAnalysis[] {
    return [...this.byKey.values()].flatMap((versions) => [...versions.values()]);
  }

  get(key: string, version: number): RegisteredAnalysis | undefined {
    return this.byKey.get(key)?.get(version);
  }

  /** The newest registered version: recalculation always uses it (the finding keeps the version it was computed with). */
  latest(key: string): RegisteredAnalysis | undefined {
    const versions = this.byKey.get(key);
    if (!versions) return undefined;
    return versions.get(Math.max(...versions.keys()));
  }

  /** After every module has registered its analyses, so the check sees them all. */
  async onApplicationBootstrap(): Promise<void> {
    await this.verify();
  }

  /** Start-up check: every declared rule is APPROVED and every golden case reproduces exactly. */
  async verify(): Promise<void> {
    for (const analysis of this.all()) {
      for (const ref of analysis.rules) {
        let resolved;
        try {
          resolved = await this.rules.get(ref.key, ref.version);
        } catch {
          throw new AnalysisRegistrationError(`Analysis ${analysis.key}@${analysis.version} reads rule ${ref.key}@${ref.version}, which does not exist`);
        }
        if (resolved.status !== 'APPROVED') {
          throw new AnalysisRegistrationError(`Analysis ${analysis.key}@${analysis.version} reads rule ${ref.key}@${ref.version}, which is not approved`);
        }
      }
      if (!isServiceAnalysis(analysis)) AnalysisRegistry.verifyGolden(analysis);
    }
    this.logger.log({ msg: 'analysis registry verified', analyses: this.size });
  }

  static verifyGolden(analysis: AnalysisDefinition): void {
    for (const golden of analysis.golden) {
      const first = analysis.run(structuredClone(golden.input));
      const second = analysis.run(structuredClone(golden.input));
      if (canonicalize(first) !== canonicalize(second)) {
        throw new AnalysisRegistrationError(`Analysis ${analysis.key}@${analysis.version} is not deterministic on golden case "${golden.name}"`);
      }
      if (canonicalize(first) !== canonicalize(golden.expected)) {
        throw new AnalysisRegistrationError(`Analysis ${analysis.key}@${analysis.version} no longer reproduces golden case "${golden.name}"`);
      }
      if (computeInputHash(analysis, golden.input) !== golden.expectedInputHash) {
        throw new AnalysisRegistrationError(`Analysis ${analysis.key}@${analysis.version} input hash changed on golden case "${golden.name}"`);
      }
    }
  }

  static validate(definition: RegisteredAnalysis): void {
    const id = `${definition.key}@${definition.version}`;
    const fail = (reason: string): never => {
      throw new AnalysisRegistrationError(`Analysis ${id}: ${reason}`);
    };
    if (!KEY_PATTERN.test(definition.key)) fail('malformed key');
    if (!Number.isSafeInteger(definition.version) || definition.version < 1 || definition.version > 2_147_483_647) fail('malformed version');
    if (!(FINDING_CONTENT_CLASSES as readonly string[]).includes(definition.contentClass)) fail('content class must be a validated calculation or an analytical observation');
    if (definition.findingTypes.length === 0 || definition.findingTypes.some((type) => !KEY_PATTERN.test(type))) fail('finding types are required and must be well formed');
    if (new Set(definition.findingTypes).size !== definition.findingTypes.length) fail('finding types are repeated');
    if (!isAccessPurpose(definition.purpose)) fail('unknown access purpose');
    if (definition.scopes.length === 0 || !arePermissionScopes([...definition.scopes])) fail('permission scopes are required and must be known');
    if (definition.rules.length > 50) fail('too many rules');
    const seen = new Set<string>();
    for (const ref of definition.rules) {
      assertRuleKey(ref.key);
      assertRuleVersion(ref.version);
      const pinned = `${ref.key}@${ref.version}`;
      if (seen.has(pinned)) fail(`rule ${pinned} is declared twice`);
      seen.add(pinned);
    }
    if (typeof definition.collect !== 'function') fail('collect is required');
    if (isServiceAnalysis(definition)) {
      if (typeof definition.runAsync !== 'function') fail('a service analysis needs runAsync');
      if (definition.contractFixtures.length === 0 || definition.contractFixtures.some((name) => !/^[a-z0-9][a-z0-9-]{0,80}$/.test(name))) {
        fail('contract fixtures are required and must be well formed (INT-007)');
      }
      return;
    }
    if (typeof definition.run !== 'function') fail('run is required');
    if (definition.golden.length === 0) fail('golden fixtures are required (INT-007)');
    AnalysisRegistry.verifyGolden(definition);
  }
}
