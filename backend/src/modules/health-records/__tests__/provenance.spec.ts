import { describe, expect, it } from 'vitest';

import {
  DocumentObservationStatus,
  InputChannel,
  RecordSource,
  VerificationStatus,
} from '../../../generated/prisma/client.js';
import {
  INFORMATION_CLASSES,
  InvalidProvenanceError,
  WORKFLOW_PROVENANCE,
  evidenceClassOf,
  informationClassOf,
  informationClassOfPair,
  isValidProvenance,
  provenanceRules,
  type ProvenanceKind,
} from '../provenance.js';

const KINDS: ProvenanceKind[] = ['RECORD', 'LAB_RESULT', 'DOCUMENT', 'PREDICTION'];
const SOURCES = Object.values(RecordSource);
const VERIFICATIONS = Object.values(VerificationStatus);
const CHANNELS = Object.values(InputChannel);

describe('provenance taxonomy (HDF-010, ADR-041)', () => {
  it('defines the seven information classes', () => {
    expect([...INFORMATION_CLASSES]).toEqual([
      'USER_REPORTED',
      'IMPORTED',
      'AI_EXTRACTED',
      'USER_CONFIRMED',
      'CLINICIAN_CONFIRMED',
      'SYSTEM_CALCULATED',
      'AI_GENERATED_EXPLANATION',
    ]);
  });

  it('maps the documented valid pairs to their classes', () => {
    const pair = (source: RecordSource, verification: VerificationStatus) => informationClassOfPair(source, verification);

    expect(pair('USER_ENTERED', 'UNVERIFIED')).toBe('USER_REPORTED');
    expect(pair('USER_ENTERED', 'CLINICIAN_CONFIRMED')).toBe('CLINICIAN_CONFIRMED');
    expect(pair('AI_EXTRACTED', 'USER_CONFIRMED')).toBe('USER_CONFIRMED');
    expect(pair('AI_EXTRACTED', 'CLINICIAN_CONFIRMED')).toBe('CLINICIAN_CONFIRMED');
    expect(pair('DEVICE_IMPORTED', 'UNVERIFIED')).toBe('IMPORTED');
    expect(pair('DEVICE_IMPORTED', 'USER_CONFIRMED')).toBe('USER_CONFIRMED');
    expect(pair('DEVICE_IMPORTED', 'CLINICIAN_CONFIRMED')).toBe('CLINICIAN_CONFIRMED');
    expect(pair('CLINICIAN_ENTERED', 'CLINICIAN_CONFIRMED')).toBe('CLINICIAN_CONFIRMED');
    expect(pair('SYSTEM_GENERATED', 'UNVERIFIED')).toBe('SYSTEM_CALCULATED');
  });

  it('refuses every other pair instead of defaulting (any REJECTED, self-confirmed reports, unconfirmed AI)', () => {
    const invalid: Array<[RecordSource, VerificationStatus]> = [
      ['USER_ENTERED', 'USER_CONFIRMED'],
      ['AI_EXTRACTED', 'UNVERIFIED'],
      ['CLINICIAN_ENTERED', 'UNVERIFIED'],
      ['SYSTEM_GENERATED', 'USER_CONFIRMED'],
      ...SOURCES.map((source) => [source, 'REJECTED'] as [RecordSource, VerificationStatus]),
    ];

    for (const [source, verification] of invalid) {
      expect(() => informationClassOfPair(source, verification)).toThrow(InvalidProvenanceError);
    }
  });

  it('gives every kind the same class as the kind-free pair function, so responses never depend on kind', () => {
    for (const kind of KINDS) {
      for (const source of SOURCES) {
        for (const verification of VERIFICATIONS) {
          for (const inputChannel of CHANNELS) {
            const stored = { source, verification, inputChannel };

            if (isValidProvenance(kind, stored)) {
              expect(informationClassOf(kind, stored)).toBe(informationClassOfPair(source, verification));
            } else {
              expect(() => informationClassOf(kind, stored)).toThrow(InvalidProvenanceError);
            }
          }
        }
      }
    }
  });

  it('never classifies a health record as AI-extracted or AI-generated', () => {
    for (const kind of KINDS) {
      for (const bySource of Object.values(provenanceRules(kind))) {
        for (const rule of Object.values(bySource ?? {})) {
          expect(['AI_EXTRACTED', 'AI_GENERATED_EXPLANATION']).not.toContain(rule?.informationClass);
        }
      }
    }
  });

  it('keeps channels honest: system only for calculations, connected data only for imports', () => {
    for (const kind of KINDS) {
      for (const source of SOURCES) {
        for (const verification of VERIFICATIONS) {
          if (isValidProvenance(kind, { source, verification, inputChannel: 'SYSTEM' })) {
            expect(source).toBe('SYSTEM_GENERATED');
          }
          if (isValidProvenance(kind, { source, verification, inputChannel: 'CONNECTED_DATA' })) {
            expect(source).toBe('DEVICE_IMPORTED');
          }
        }
      }
    }

    // Predictions are system calculations only; documents are uploads or imports only.
    expect(isValidProvenance('PREDICTION', { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' })).toBe(false);
    expect(isValidProvenance('DOCUMENT', { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' })).toBe(false);
  });

  it('describes every server workflow with valid provenance and a recorded channel', () => {
    const kindsFor: Record<keyof typeof WORKFLOW_PROVENANCE, ProvenanceKind[]> = {
      patientStructuredEntry: ['RECORD'],
      patientQuickLog: ['RECORD'],
      patientText: ['RECORD'],
      deviceCount: ['RECORD'],
      documentReviewConfirmation: ['LAB_RESULT'],
      documentUpload: ['DOCUMENT'],
      systemCalculation: ['PREDICTION', 'RECORD'],
    };

    for (const [name, provenance] of Object.entries(WORKFLOW_PROVENANCE)) {
      expect(provenance.inputChannel).not.toBe('UNRECORDED');
      for (const kind of kindsFor[name as keyof typeof WORKFLOW_PROVENANCE]) {
        expect(isValidProvenance(kind, provenance), `${name} as ${kind}`).toBe(true);
      }
    }
  });

  it('classifies extracted evidence by review state, separately from record verification', () => {
    expect(evidenceClassOf(DocumentObservationStatus.PENDING_REVIEW)).toBe('AI_EXTRACTED');
    expect(evidenceClassOf(DocumentObservationStatus.REJECTED)).toBe('AI_EXTRACTED');
    expect(evidenceClassOf(DocumentObservationStatus.USER_CONFIRMED)).toBe('USER_CONFIRMED');
    expect(evidenceClassOf(DocumentObservationStatus.USER_CORRECTED)).toBe('USER_CONFIRMED');
    expect(evidenceClassOf(DocumentObservationStatus.CLINICIAN_CONFIRMED)).toBe('CLINICIAN_CONFIRMED');
    expect(evidenceClassOf(DocumentObservationStatus.CLINICIAN_CORRECTED)).toBe('CLINICIAN_CONFIRMED');
  });
});
