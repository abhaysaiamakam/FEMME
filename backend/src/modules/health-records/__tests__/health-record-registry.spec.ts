import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PERMISSION_SCOPES } from '../../access-control/constants/permission-scopes.js';
import {
  EDITABLE_HEALTH_RECORD_TABLES,
  HEALTH_RECORD_TABLES,
  NON_QUANTITY_NUMERIC_COLUMNS,
  TABLE_REGISTRY,
} from '../health-record-registry.js';
import { UNIT_BY_CODE, UNIT_KINDS } from '../../units/unit-registry.js';
import { WELLBEING_PRIVACY } from '../../wellbeing/wellbeing-privacy.js';
import { SECTIONS } from '../../health-profile/sections/section-definitions.js';

const ROOT = join(import.meta.dirname, '../../../..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === 'generated' || name === '__tests__' ? [] : sourceFiles(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

const delegate = (model: string) => model.charAt(0).toLowerCase() + model.slice(1);
const GENERIC_SECTIONS_WRITER = 'src/modules/health-profile/sections/profile-sections.service.ts';

describe('health-record registry conformance (ADR-042)', () => {
  it('classifies every Prisma model', () => {
    const schema = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
    const models = [...schema.matchAll(/^model (\w+) \{/gm)].map((match) => match[1]).sort();

    expect(Object.keys(TABLE_REGISTRY).sort()).toEqual(models);
  });

  it('names the unit registry kind and the coding columns of every coded unit column (M2.3)', () => {
    const schema = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
    const columnsOf = (model: string) => {
      const body = schema.match(new RegExp(`^model ${model} \\{([\\s\\S]*?)^\\}`, 'm'))?.[1] ?? '';
      return new Set([...body.matchAll(/^\s{2}(\w+)\s/gm)].map((match) => match[1]));
    };

    for (const entry of HEALTH_RECORD_TABLES) {
      const table = entry.table;
      for (const quantity of entry.quantities) {
        if (quantity.coding) {
          expect(quantity.unit, `${table}.${quantity.value}`).not.toBeNull();
          expect(columnsOf(table), table).toContain(quantity.coding.codeColumn);
          expect(columnsOf(table), table).toContain(quantity.coding.mappingColumn);
        }

        if (quantity.unitKind !== undefined) {
          expect(quantity.unit, `${table}.${quantity.value}`).not.toBeNull();
          expect(['BY_TYPE', 'ANY', ...UNIT_KINDS], `${table}.${quantity.value}`).toContain(quantity.unitKind);
        }
      }
    }

    // The tables whose unit is free or typed text are the ones that carry coding columns.
    expect(HEALTH_RECORD_TABLES.filter((entry) => entry.quantities.some((quantity) => quantity.coding)).map((entry) => entry.table).sort()).toEqual(['HydrationEntry', 'LaboratoryResult', 'Measurement']);
  });

  describe('what every number is (HDF-029)', () => {
    const quantities = HEALTH_RECORD_TABLES.flatMap((entry) => entry.quantities.map((quantity) => ({ table: entry.table, ...quantity })));

    it('declares exactly one of a unit column, a fixed unit or dimensionless for every quantity', () => {
      for (const quantity of quantities) {
        const declared = [quantity.unit !== null, quantity.fixedUnit !== undefined, quantity.dimensionless !== undefined].filter(Boolean);
        expect(declared, `${quantity.table}.${quantity.value}`).toHaveLength(1);
      }
    });

    it('represents every age and other duration as a time quantity with the unit its name says, never as dimensionless', () => {
      const fixed = Object.fromEntries(quantities.filter((quantity) => quantity.fixedUnit).map((quantity) => [`${quantity.table}.${quantity.value}`, quantity.fixedUnit]));
      expect(fixed).toEqual({
        'ActivityEntry.durationMinutes': 'min',
        'FamilyHistoryEntry.onsetAgeYears': 'a',
        'FeedingEntry.durationMinutes': 'min',
        'LifestyleProfile.typicalSleepHours': 'h',
        'MedicationSchedule.intervalDays': 'd',
        'Pregnancy.gestationWeeksAtEnd': 'wk',
        'ReproductiveHistory.menarcheAgeYears': 'a',
        'ReproductiveHistory.usualCycleLengthDays': 'd',
        'SleepEntry.durationMinutes': 'min',
      });
      for (const [name, code] of Object.entries(fixed)) expect(UNIT_BY_CODE.get(code!)?.kind, name).toBe('TIME');

      const unitFor: Record<string, string> = { Years: 'a', Weeks: 'wk', Days: 'd', Hours: 'h', Minutes: 'min' };
      for (const quantity of quantities) {
        const suffix = Object.keys(unitFor).find((word) => quantity.value.includes(word));
        if (suffix) expect(quantity.fixedUnit, `${quantity.table}.${quantity.value}`).toBe(unitFor[suffix]);
        if (/age/i.test(quantity.value.replace(/dosage|dosageUnit/i, ''))) expect(quantity.dimensionless, `${quantity.table}.${quantity.value}`).toBeUndefined();
      }
    });

    it('keeps dimensionless for counts and probabilities only', () => {
      expect(Object.fromEntries(quantities.filter((quantity) => quantity.dimensionless).map((quantity) => [`${quantity.table}.${quantity.value}`, quantity.dimensionless]))).toEqual({
        'ActivityEntry.steps': 'COUNT',
        'CyclePrediction.confidence': 'PROBABILITY',
        'Pregnancy.plurality': 'COUNT',
      });
    });

    it('accounts for every numeric column of every health record: a declared quantity, or a listed non-quantity with its reason', () => {
      const schema = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
      const missing: string[] = [];
      const stale: string[] = [];
      for (const entry of HEALTH_RECORD_TABLES) {
        const body = schema.match(new RegExp(`^model ${entry.table} \\{([\\s\\S]*?)^\\}`, 'm'))![1];
        const numeric = [...body.matchAll(/^\s{2}(\w+)\s+(?:Int|Decimal|Float|BigInt)(?:\[\]|\?)?\s/gm)].map((match) => match[1]).filter((column) => column !== 'revision');
        const declared = new Set(entry.quantities.map((quantity) => quantity.value));
        const excluded = Object.keys(NON_QUANTITY_NUMERIC_COLUMNS[entry.table] ?? {});
        for (const column of numeric) if (!declared.has(column) && !excluded.includes(column)) missing.push(`${entry.table}.${column}`);
        for (const column of excluded) if (!numeric.includes(column) || declared.has(column)) stale.push(`${entry.table}.${column}`);
      }
      expect(missing).toEqual([]);
      expect(stale).toEqual([]);
    });
  });

  it('declares registered permission scopes and existing writer files for every health record', () => {
    for (const entry of HEALTH_RECORD_TABLES) {
      expect(PERMISSION_SCOPES, entry.table).toHaveProperty(entry.permissionScope);
      expect(entry.writers.length, entry.table).toBeGreaterThan(0);

      for (const writer of entry.writers) {
        expect(existsSync(join(ROOT, writer)), writer).toBe(true);
      }
    }
  });

  it('writes health records and extraction evidence only from registered services (no channel-specific writers)', () => {
    const files = sourceFiles(join(ROOT, 'src'));

    for (const [table, entry] of Object.entries(TABLE_REGISTRY)) {
      if (entry.role !== 'HEALTH_RECORD' && entry.role !== 'EXTRACTION_EVIDENCE') continue;

      const write = new RegExp(`\\.${delegate(table)}\\.(create|createMany|upsert|update|updateMany)\\(`);
      // A section definition (`delegate: '<name>'`) binds a table to the generic sections writer (M1.5).
      const binding = new RegExp(`delegate: '${delegate(table)}'`);
      const writers = [
        ...new Set(
          files.flatMap((file) => {
            const text = readFileSync(file, 'utf8');
            const relative = file.slice(ROOT.length + 1);
            return [
              ...(write.test(text) ? [relative] : []),
              ...(binding.test(text) ? [GENERIC_SECTIONS_WRITER] : []),
            ];
          }),
        ),
      ].sort();

      expect(writers, table).toEqual([...entry.writers].sort());
    }
  });

  it('sets health-record provenance only through named server workflows', () => {
    const files = sourceFiles(join(ROOT, 'src/modules'));

    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      // No service may hand-pick a source value for a stored record outside provenance.ts.
      if (!file.endsWith('health-records/provenance.ts')) {
        expect(text, file).not.toMatch(/\binputChannel:\s*InputChannel\./);
      }
    }
  });

  // --- Correction policy (M2.2, ADR-043) -----------------------------------

  const schema = () => readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
  const modelBody = (model: string) => {
    const match = schema().match(new RegExp(`^model ${model} \\{([\\s\\S]*?)^\\}`, 'm'));
    expect(match, model).not.toBeNull();
    return match![1];
  };
  const migrationsSql = () =>
    readdirSync(join(ROOT, 'prisma/migrations'))
      .filter((name) => statSync(join(ROOT, 'prisma/migrations', name)).isDirectory())
      .map((name) => readFileSync(join(ROOT, 'prisma/migrations', name, 'migration.sql'), 'utf8'))
      .join('\n');

  it('gives every health record a correction policy with unique route keys', () => {
    const keys = EDITABLE_HEALTH_RECORD_TABLES.map((entry) => entry.correction.routeKey);
    expect(new Set(keys).size).toBe(keys.length);

    for (const entry of HEALTH_RECORD_TABLES) {
      if (!entry.correction.editable) {
        expect(entry.correction.reason.length, entry.table).toBeGreaterThan(20);
      }
    }

    expect(EDITABLE_HEALTH_RECORD_TABLES.map((entry) => entry.table).sort()).toEqual([
      'Allergy',
      'Appointment',
      'ContraceptionPeriod',
      'CycleRecord',
      'FamilyHistoryEntry',
      'HealthEvent',
      'HealthGoal',
      'HealthProfile',
      'LaboratoryResult',
      'Measurement',
      'MedicalCondition',
      'Medication',
      'MedicationDoseLog',
      'MedicationReaction',
      'MedicationSchedule',
      'AppointmentNote',
      'PlanItem',
      'Pregnancy',
      'ReproductiveHistory',
      'ReproductiveObservation',
      'SymptomEntry',
      'LifestyleProfile',
      'SleepEntry',
      'ActivityEntry',
      'FoodEntry',
      'HydrationEntry',
      'WellbeingCheckIn',
      'JournalEntry',
      'BleedingDay',
      'PmddDay',
      'TryingPeriod',
      'LifeStageEntry',
      'PregnancyDating',
      'PregnancyMilestone',
      'PregnancyBodyChange',
      'PregnancyPhoto',
      'PregnancyTest',
      'MigraineEpisode',
      'MigraineEpisodeMedicine',
      'SkinHairDetail',
      'PainDetail',
      'PainDetailMedicine',
    ].sort());
  });

  it('gives exactly the editable tables the revision columns and both revision triggers', () => {
    const sql = migrationsSql();

    for (const entry of HEALTH_RECORD_TABLES) {
      const body = modelBody(entry.table);
      const hasColumns = /^\s+revision\s+Int\b/m.test(body) && /^\s+lastCorrectedAt\s+DateTime\?/m.test(body);
      // Arguments (columns excluded from history, M1.5) are allowed; table, timing and function are not negotiable.
      const capture = new RegExp(
        `CREATE TRIGGER "${entry.table}_revision_capture" BEFORE UPDATE ON "${entry.table}" FOR EACH ROW\\s+EXECUTE FUNCTION "femme_record_revision_capture"\\(`,
      ).test(sql);
      const cleanup = sql.includes(
        `CREATE TRIGGER "${entry.table}_revision_cleanup" AFTER DELETE ON "${entry.table}" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();`,
      );

      expect({ table: entry.table, hasColumns, capture, cleanup }).toEqual({
        table: entry.table,
        hasColumns: entry.correction.editable,
        capture: entry.correction.editable,
        cleanup: entry.correction.editable,
      });
    }
  });

  it('classifies revision history and never writes it from application code', () => {
    expect(TABLE_REGISTRY.RecordRevision?.role).toBe('REVISION_HISTORY');

    const write = /\.recordRevision\.(create|createMany|upsert|update|updateMany|delete|deleteMany)\(/;
    const rawWrite = /(INSERT INTO|UPDATE|DELETE FROM)\s+"RecordRevision"/;

    for (const file of sourceFiles(join(ROOT, 'src'))) {
      const text = readFileSync(file, 'utf8');
      expect(write.test(text), file).toBe(false);
      expect(rawWrite.test(text), file).toBe(false);
    }
  });

  it('reads unreviewed legacy data only from its registered readers (ADR-048)', () => {
    const legacy = Object.entries(TABLE_REGISTRY).filter(([, entry]) => entry.role === 'LEGACY_UNREVIEWED');
    expect(legacy.map(([table]) => table)).toEqual(['ProfileLegacyData']);

    for (const [table, entry] of legacy) {
      const access = new RegExp(`\\.${delegate(table)}\\.|"${table}"`);
      const readers = sourceFiles(join(ROOT, 'src'))
        .filter((file) => access.test(readFileSync(file, 'utf8')))
        .map((file) => file.slice(ROOT.length + 1))
        .sort();
      expect(readers, table).toEqual([...(entry as { readers: string[] }).readers].sort());
    }
  });

  it('reads her onboarding choices only from their registered readers (M1.6, D8)', () => {
    const owned = Object.entries(TABLE_REGISTRY).filter(([, entry]) => entry.role === 'OWNER_CONTEXT');
    // M2.4 added her duplicate decisions: the same restriction, one reader.
    // M14.1 added her preferences, their change history, her daily use counts and her pause switch (one reader).
    // M5.2 added her document tags; M8.2 her medication reminders; M8.3 her check-ins; M14.3 her feedback and outcomes; M14.4 what FEMME noticed for her; M9.3 her reports.
    expect(owned.map(([table]) => table).sort()).toEqual(['AdaptationFeedback', 'AdaptationOutcome', 'AiConversation', 'AiMemoryItem', 'AiMessage', 'AiMessageFeedback', 'AiRecordDraft', 'AiSetting', 'AiTrace', 'BehaviourDay', 'BehaviourSetting', 'CheckInOccurrence', 'CheckInPreference', 'CheckInSchedule', 'ConditionPromptRefusal', 'DocumentEvent', 'DocumentTag', 'DocumentTagLink', 'DuplicateDecision', 'EngagementDay', 'FertilityDocument', 'FertilityLogSetting', 'JourneySelection', 'LabFollowUpReminder', 'LoggingReminder', 'MedicationReminder', 'MedicationReminderPreference', 'MedicationReminderSetting', 'ModuleSelection', 'OnboardingState', 'OnboardingStepControl', 'PatternSearchSetting', 'PersonalisationControl', 'PreferenceChange', 'PreferenceEntry', 'ProactiveDecision', 'ProactiveKindStat', 'ProactiveObservation', 'ReportArtefact', 'ReportDraft']);

    for (const [table, entry] of owned) {
      const access = new RegExp(`\\.${delegate(table)}\\.|"${table}"`);
      const readers = sourceFiles(join(ROOT, 'src'))
        .filter((file) => access.test(readFileSync(file, 'utf8')))
        .map((file) => file.slice(ROOT.length + 1))
        .sort();
      expect(readers, table).toEqual([...(entry as { readers: string[] }).readers].sort());
    }
  });

  it('keeps derived findings owner-only: only registered readers touch their tables (M7.1)', () => {
    const derived = Object.entries(TABLE_REGISTRY).filter(([, entry]) => entry.role === 'DERIVED_FINDING');
    expect(derived.map(([table]) => table).sort()).toEqual(['Finding', 'FindingDeletionGeneration', 'FindingEvidence', 'FindingEvidenceSet', 'FindingInput', 'FindingRulePin']);

    for (const [table, entry] of derived) {
      const access = new RegExp(`\\.${delegate(table)}\\.|"${table}"`);
      const readers = sourceFiles(join(ROOT, 'src'))
        .filter((file) => !file.endsWith('health-record-registry.ts') && access.test(readFileSync(file, 'utf8')))
        .map((file) => file.slice(ROOT.length + 1))
        .sort();
      expect(readers, table).toEqual([...(entry as { readers: string[] }).readers].sort());
    }
  });

  // ADR-050: lifestyle data is read only by allow-listed readers. The only file naming the table
  // or its delegate is the section definition, which binds it to the generic sections service.
  it('marks exactly the unshared profile sections as owner-only (plan §5.1)', () => {
    const ownerOnly = HEALTH_RECORD_TABLES.filter((entry) => entry.ownerOnly).map((entry) => entry.table).sort();
    const unshared = Object.values(SECTIONS).filter((definition) => !definition.shareable).map((definition) => definition.table);
    // Besides unshared profile sections, the M10.1 records with no share scope (the journal).
    const unscoped = Object.entries(WELLBEING_PRIVACY).filter(([, rule]) => rule.scope === null).map(([table]) => table);
    // M10.3: her migraine details have no share route; sharing them waits for W5.
    const moduleOnly = ['MigraineEpisode', 'MigraineEpisodeMedicine', 'SkinHairDetail', 'PainDetail', 'PainDetailMedicine', 'PmddDay', 'TryingPeriod', 'LifeStageEntry', 'PregnancyDating', 'PregnancyMilestone', 'PregnancyBodyChange', 'PregnancyPhoto', 'PregnancyTest', 'AttemptDay', 'PeriodsStoppedStatement', 'NoHormonalMedicinesStatement', 'Appointment', 'MovementSession', 'Contraction', 'PlanItem', 'FeedingEntry', 'AppointmentNote'];
    expect(ownerOnly).toEqual([...unshared, ...unscoped, ...moduleOnly].sort());
    expect(ownerOnly).toEqual(['Appointment', 'AppointmentNote', 'AttemptDay', 'Contraction', 'FeedingEntry', 'HealthGoal', 'JournalEntry', 'LifeStageEntry', 'MigraineEpisode', 'MigraineEpisodeMedicine', 'MovementSession', 'NoHormonalMedicinesStatement', 'PainDetail', 'PainDetailMedicine', 'PeriodsStoppedStatement', 'PlanItem', 'PmddDay', 'PregnancyBodyChange', 'PregnancyDating', 'PregnancyMilestone', 'PregnancyPhoto', 'PregnancyTest', 'SkinHairDetail', 'TryingPeriod']);
  });

  it('derives extra read scopes only from a stored row column, and only for categorised health events (plan §5.2)', () => {
    const withRowScopes = HEALTH_RECORD_TABLES.filter((entry) => entry.rowScopes).map((entry) => [entry.table, entry.rowScopes]);
    expect(withRowScopes).toEqual([['HealthEvent', { column: 'category', extraScopes: ['REPRODUCTIVE_HEALTH'] }]]);
    const schema = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
    const model = schema.slice(schema.indexOf('model HealthEvent {'));
    expect(model.slice(0, model.indexOf('\n}'))).toMatch(/\n\s+category\s+HealthEventCategory\?/);
  });

  it('reads the raw partial-date columns of conditions and events only through the one mapper (plan §4.5)', () => {
    // record-dates.ts builds the column names from the field (`${field}Precision`); the
    // timeline reads them in SQL. Profile sections have their own tables and mapper.
    const raw = /\b(occurred|ended|diagnosed|resolved)(Precision|TimeZoneSource|TimeZone)\b/;
    const allowed = new Set([
      'src/modules/health-timeline/health-timeline.query.ts',
      'src/modules/health-records/health-record-registry.ts',
      'src/modules/health-profile/sections/profile-sections.service.ts',
      'src/modules/health-profile/sections/section-definitions.ts',
    ]);
    const readers = sourceFiles(join(ROOT, 'src'))
      .filter((file) => raw.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(ROOT.length + 1))
      .filter((file) => !allowed.has(file));
    expect(readers).toEqual([]);
    expect(readFileSync(join(ROOT, 'src/modules/health-profile/sections/section-definitions.ts'), 'utf8')).not.toMatch(/\b(occurred|diagnosed|resolved)(Precision|TimeZone)/);
  });

  it('keeps one health identity: no other model stores demographic fields, and only the profile module reads it (IDN-001)', () => {
    const schema = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
    const demographic = /^\s+(displayName|birthDate|dateOfBirth|countryCode|sexAtBirth|genderIdentity)\s+[A-Z]/m;
    const owners = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
      .filter((match) => demographic.test(match[2]))
      .map((match) => match[1]);
    // StaffAccount.displayName is a staff operator's name, not a patient demographic.
    expect(owners.filter((name) => name !== 'StaffAccount')).toEqual(['HealthProfile']);

    const readers = sourceFiles(join(ROOT, 'src'))
      .filter((file) => /\.healthProfile\.|"HealthProfile"/.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(ROOT.length + 1))
      .filter((file) => !file.startsWith('src/modules/health-profile/') && !file.endsWith('health-record-registry.ts'));
    expect(readers).toEqual([]);
  });

  it('keeps conditions, events and medications out of the profile tables (plan §3.1, one-record principle)', () => {
    const schema = readFileSync(join(ROOT, 'prisma/schema.prisma'), 'utf8');
    const profileModels = ['HealthProfile', 'ReproductiveHistory', 'Pregnancy', 'ContraceptionPeriod', 'Allergy', 'FamilyHistoryEntry', 'LifestyleProfile', 'HealthGoal', 'ProfileSectionAssertion'];
    for (const name of profileModels) {
      const start = schema.indexOf(`model ${name} {`);
      const body = schema.slice(start, schema.indexOf('\n}', start));
      // No relation to her conditions or events; medications only through the owner-checked link.
      expect(body, name).not.toMatch(/\s(MedicalCondition|HealthEvent)(\[\]|\?)?\s/);
      const fields = [...body.matchAll(/^\s+([a-zA-Z]+)\s+[A-Z]/gm)].map((match) => match[1]);
      const copies = fields.filter((field) =>
        /^(condition|medication|diagnosed|resolved|occurred|dosage|frequency|prescribed)/i.test(field) &&
        field !== 'medicationId' && field !== 'medication' &&
        // A relative's condition (family history) is not her condition record.
        !(name === 'FamilyHistoryEntry' && (field === 'conditionText' || field === 'conditionCode')),
      );
      expect(copies, name).toEqual([]);
    }
  });

  it('reads lifestyle data only through its allow-listed reader', () => {
    const access = /\.lifestyleProfile\.|"LifestyleProfile"|'lifestyleProfile'/;
    const files = sourceFiles(join(ROOT, 'src'))
      .filter((file) => access.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(ROOT.length + 1))
      .filter((file) => !file.endsWith('health-record-registry.ts'))
      .sort();
    expect(files).toEqual(['src/modules/health-profile/sections/section-definitions.ts']);
    expect(readFileSync(join(ROOT, 'src/modules/health-profile/sections/section-definitions.ts'), 'utf8')).toMatch(/delegate: 'lifestyleProfile'/);
  });

  it('sets the revision context only through the revision helper', () => {
    for (const file of sourceFiles(join(ROOT, 'src'))) {
      if (file.endsWith('health-records/record-revision.ts')) continue;
      expect(readFileSync(file, 'utf8'), file).not.toContain('femme.revision_context');
    }
  });
});

