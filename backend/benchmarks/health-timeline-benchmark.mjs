import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { buildHealthTimelineQuery } from
  '../dist/modules/health-timeline/health-timeline.query.js';

const EXPECTED_DATABASE = 'femme_test';
const WARMUP_RUNS = 5;
const MEASURED_RUNS = 25;
const PAGE_SIZE = 100;

const counts = {
  healthEvents: 2500,
  conditions: 300,
  symptoms: 800,
  cycles: 600,
  predictions: 400,
  medications: 500,
  schedules: 500,
  doses: 1000,
  reactions: 300,
  measurements: 1500,
  documents: 400,
  extractions: 400,
  observations: 400,
  reviews: 400,
  laboratoryResults: 1000,
};

const totalSourceRecords = Object.values(counts)
  .reduce((total, value) => total + value, 0);

const expectedEventsWithoutPredictions = 14700;
const expectedEventsWithPredictions = 15100;

const prefix = `htb_${randomUUID().replaceAll('-', '')}`;
const userId = `${prefix}_user`;
const email = `${prefix}@benchmark.invalid`;

function percentile(values, proportion) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(
    0,
    Math.ceil(proportion * sorted.length) - 1,
  );
  return sorted[index];
}

function summarizePlan(node, depth = 0, output = []) {
  output.push({
    depth,
    node: node['Node Type'],
    relation: node['Relation Name'] ?? null,
    index: node['Index Name'] ?? null,
    indexCondition: node['Index Cond'] ?? null,
    filter: node['Filter'] ?? null,
    recheckCondition: node['Recheck Cond'] ?? null,
    rowsRemovedByFilter: node['Rows Removed by Filter'] ?? null,
    rowsRemovedByIndexRecheck:
      node['Rows Removed by Index Recheck'] ?? null,
    heapFetches: node['Heap Fetches'] ?? null,
    planRows: node['Plan Rows'] ?? null,
    actualRows: node['Actual Rows'] ?? null,
    loops: node['Actual Loops'] ?? null,
    actualTotalTimeMs: node['Actual Total Time'] ?? null,
    sharedHitBlocks: node['Shared Hit Blocks'] ?? null,
    sharedReadBlocks: node['Shared Read Blocks'] ?? null,
    tempReadBlocks: node['Temp Read Blocks'] ?? null,
    tempWrittenBlocks: node['Temp Written Blocks'] ?? null,
    sortMethod: node['Sort Method'] ?? null,
    sortSpaceUsed: node['Sort Space Used'] ?? null,
    sortSpaceType: node['Sort Space Type'] ?? null,
  });

  for (const child of node.Plans ?? []) {
    summarizePlan(child, depth + 1, output);
  }

  return output;
}


async function benchmarkAdditionalQuery(client, name, query) {
  console.log(`\n\n========== ${name} ==========`);

  console.log("Parameterized production query:", {
    sqlLength: query.text.length,
    parameterCount: query.values.length,
    pageSize: PAGE_SIZE,
  });

  const explain = await client.query({
    text: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.text}`,
    values: query.values,
  });

  const rawPlan = explain.rows[0]["QUERY PLAN"];
  const planDocument = Array.isArray(rawPlan)
    ? rawPlan[0]
    : JSON.parse(rawPlan)[0];

  console.log("\nPOSTGRESQL EXECUTION PLAN");
  console.log(JSON.stringify({
    planningTimeMs: planDocument["Planning Time"],
    executionTimeMs: planDocument["Execution Time"],
    nodes: summarizePlan(planDocument.Plan),
  }, null, 2));

  for (let i = 0; i < WARMUP_RUNS; i++) {
    await client.query({
      text: query.text,
      values: query.values,
    });
  }

  const durations = [];
  let returnedRows = 0;

  for (let i = 0; i < MEASURED_RUNS; i++) {
    const startedAt = performance.now();

    const result = await client.query({
      text: query.text,
      values: query.values,
    });

    durations.push(performance.now() - startedAt);
    returnedRows = result.rows.length;
  }

  const mean = durations.reduce((sum, value) => sum + value, 0)
    / durations.length;

  console.log("\nWARM-CACHE QUERY TIMINGS");
  console.log({
    warmupRuns: WARMUP_RUNS,
    measuredRuns: MEASURED_RUNS,
    returnedRowsPerPage: returnedRows,
    medianMs: Number(percentile(durations, 0.50).toFixed(3)),
    p95Ms: Number(percentile(durations, 0.95).toFixed(3)),
    meanMs: Number(mean.toFixed(3)),
    minMs: Number(Math.min(...durations).toFixed(3)),
    maxMs: Number(Math.max(...durations).toFixed(3)),
  });
}

async function main() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error('DATABASE_URL is missing. Load .env.e2e.');
  }

  const configuredDatabase = decodeURIComponent(
    new URL(connectionString).pathname.slice(1),
  );

  if (configuredDatabase !== EXPECTED_DATABASE) {
    throw new Error(
      `Refusing to run: expected ${EXPECTED_DATABASE}, got ${configuredDatabase}.`,
    );
  }

  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 5000,
    application_name: 'femme-health-timeline-benchmark',
  });

  let connected = false;
  let inTransaction = false;

  try {
    await client.connect();
    connected = true;

    const identity = await client.query(`
      SELECT
        current_database() AS database,
        current_user AS role,
        inet_server_port() AS port
    `);

    if (identity.rows[0]?.database !== EXPECTED_DATABASE) {
      throw new Error('Connected database identity did not match.');
    }

    console.log('\nDATABASE IDENTITY');
    console.table(identity.rows);

    await client.query('BEGIN');
    inTransaction = true;

    await client.query("SET LOCAL statement_timeout = '90s'");
    await client.query("SET LOCAL lock_timeout = '5s'");

    console.log('\nCreating isolated synthetic benchmark user...');

    await client.query(
      `
        INSERT INTO "User"
          ("id", "email", "passwordHash", "createdAt", "updatedAt")
        VALUES
          ($1, $2, $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `,
      [userId, email, 'benchmark-only-not-a-valid-login-hash'],
    );

    const seed = async (name, sql, count) => {
      await client.query(sql, [userId, prefix, count]);
      console.log(`Seeded ${name}: ${count}`);
    };

    await seed(
      'HealthEvent',
      `
        INSERT INTO "HealthEvent"
          ("id", "userId", "type", "title", "description", "occurredAt", "updatedAt")
        SELECT
          $2 || '_health_event_' || s.n::text,
          $1,
          'OTHER',
          'Benchmark health event ' || s.n::text,
          'Synthetic timeline benchmark event',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 hour',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.healthEvents,
    );

    await seed(
      'MedicalCondition',
      `
        INSERT INTO "MedicalCondition"
          ("id", "userId", "name", "status", "diagnosedAt", "resolvedAt", "updatedAt")
        SELECT
          $2 || '_condition_' || s.n::text,
          $1,
          'Benchmark condition ' || s.n::text,
          'RESOLVED',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '15 days',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.conditions,
    );

    await seed(
      'SymptomEntry',
      `
        INSERT INTO "SymptomEntry"
          ("id", "userId", "conditionId", "name", "description",
           "severity", "startedAt", "endedAt", "updatedAt")
        SELECT
          $2 || '_symptom_' || s.n::text,
          $1,
          $2 || '_condition_' || (((s.n - 1) % 300) + 1)::text,
          'Benchmark symptom ' || s.n::text,
          'Synthetic benchmark symptom',
          'MODERATE',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '2 days',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.symptoms,
    );

    await seed(
      'CycleRecord',
      `
        INSERT INTO "CycleRecord"
          ("id", "userId", "periodStart", "periodEnd",
           "bleedingIntensity", "cycleNotes", "updatedAt")
        SELECT
          $2 || '_cycle_' || s.n::text,
          $1,
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '5 days',
          'MEDIUM',
          'Synthetic benchmark cycle',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.cycles,
    );

    await seed(
      'CyclePrediction',
      `
        INSERT INTO "CyclePrediction"
          ("id", "userId", "cycleRecordId", "type",
           "predictedDate", "algorithmVersion")
        SELECT
          $2 || '_prediction_' || s.n::text,
          $1,
          $2 || '_cycle_' || (((s.n - 1) % 600) + 1)::text,
          'NEXT_PERIOD',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '30 days',
          'benchmark-v1'
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.predictions,
    );

    await seed(
      'Medication',
      `
        INSERT INTO "Medication"
          ("id", "userId", "conditionId", "name", "strength",
           "dosage", "frequency", "prescribedBy", "prescribedAt",
           "startedAt", "endedAt", "status", "updatedAt")
        SELECT
          $2 || '_medication_' || s.n::text,
          $1,
          $2 || '_condition_' || (((s.n - 1) % 300) + 1)::text,
          'Benchmark medication ' || s.n::text,
          '500 mg',
          '1',
          'Daily',
          'Synthetic benchmark clinician',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '1 day',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '30 days',
          'DISCONTINUED',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.medications,
    );

    await seed(
      'MedicationSchedule',
      `
        INSERT INTO "MedicationSchedule"
          ("id", "userId", "medicationId", "frequencyType",
           "timesOfDay", "daysOfWeek", "startsAt", "endsAt",
           "isActive", "updatedAt")
        SELECT
          $2 || '_schedule_' || s.n::text,
          $1,
          $2 || '_medication_' || s.n::text,
          'DAILY',
          ARRAY['08:00']::text[],
          ARRAY[1,2,3,4,5,6,7]::int[],
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '30 days',
          false,
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.schedules,
    );

    await seed(
      'MedicationDoseLog',
      `
        INSERT INTO "MedicationDoseLog"
          ("id", "userId", "medicationId", "scheduleId",
           "status", "scheduledFor", "takenAt", "recordedAt")
        SELECT
          $2 || '_dose_' || s.n::text,
          $1,
          $2 || '_medication_' || (((s.n - 1) % 500) + 1)::text,
          $2 || '_schedule_' || (((s.n - 1) % 500) + 1)::text,
          'TAKEN',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 hour',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 hour',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 hour'
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.doses,
    );

    await seed(
      'MedicationReaction',
      `
        INSERT INTO "MedicationReaction"
          ("id", "userId", "medicationId", "symptomEntryId",
           "name", "description", "severity", "startedAt", "endedAt", "updatedAt")
        SELECT
          $2 || '_reaction_' || s.n::text,
          $1,
          $2 || '_medication_' || (((s.n - 1) % 500) + 1)::text,
          $2 || '_symptom_' || (((s.n - 1) % 800) + 1)::text,
          'Benchmark reaction ' || s.n::text,
          'Synthetic benchmark reaction',
          'MILD',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '2 days',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.reactions,
    );

    await seed(
      'Measurement',
      `
        INSERT INTO "Measurement"
          ("id", "userId", "type", "value", "unit", "measuredAt")
        SELECT
          $2 || '_measurement_' || s.n::text,
          $1,
          'WEIGHT',
          (60 + (s.n % 20))::numeric,
          'kg',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day'
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.measurements,
    );

    await seed(
      'MedicalDocument',
      `
        INSERT INTO "MedicalDocument"
          ("id", "userId", "type", "status", "originalFilename",
           "mimeType", "fileSize", "storageKey", "documentDate", "uploadedAt", "updatedAt")
        SELECT
          $2 || '_document_' || s.n::text,
          $1,
          'LAB_REPORT',
          'CONFIRMED',
          'benchmark-report-' || s.n::text || '.pdf',
          'application/pdf',
          128::bigint,
          $2 || '_storage_' || s.n::text,
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 day' + INTERVAL '2 hours',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.documents,
    );

    await seed(
      'DocumentExtraction',
      `
        INSERT INTO "DocumentExtraction"
          ("id", "documentId", "status", "processingVersion",
           "reviewedAt", "reviewedBy", "updatedAt")
        SELECT
          $2 || '_extraction_' || s.n::text,
          $2 || '_document_' || s.n::text,
          'COMPLETED',
          'benchmark-v1',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          $1,
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.extractions,
    );

    await seed(
      'DocumentObservation',
      `
        INSERT INTO "DocumentObservation"
          ("id", "extractionId", "position", "originalTestName",
           "originalValue", "originalUnit", "originalReferenceRange",
           "originalEvidence", "sourcePage", "reviewStatus",
           "reviewedTestName", "reviewedValue", "reviewedUnit",
           "reviewedReferenceRange", "reviewedById", "reviewedAt", "updatedAt")
        SELECT
          $2 || '_observation_' || s.n::text,
          $2 || '_extraction_' || s.n::text,
          0,
          'Hemoglobin',
          '13.5',
          'g/dL',
          '12.0 - 16.0',
          'Hemoglobin 13.5 g/dL',
          1,
          'USER_CONFIRMED',
          'Hemoglobin',
          '13.5',
          'g/dL',
          '12.0 - 16.0',
          $1,
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.observations,
    );

    await seed(
      'DocumentObservationReview',
      `
        INSERT INTO "DocumentObservationReview"
          ("id", "observationId", "actorId", "reviewerRole", "action",
           "reviewedTestName", "reviewedValue", "reviewedUnit",
           "reviewedReferenceRange", "createdAt")
        SELECT
          $2 || '_review_' || s.n::text,
          $2 || '_observation_' || s.n::text,
          $1,
          'PATIENT',
          'CONFIRMED',
          'Hemoglobin',
          '13.5',
          'g/dL',
          '12.0 - 16.0',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 day'
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.reviews,
    );

    await seed(
      'LaboratoryResult',
      `
        INSERT INTO "LaboratoryResult"
          ("id", "userId", "sourceDocumentId", "sourceObservationId",
           "conditionId", "testName", "value", "unit", "referenceRange",
           "collectedAt", "reportedAt", "source", "verification", "updatedAt")
        SELECT
          $2 || '_lab_' || s.n::text,
          $1,
          $2 || '_document_' || (((s.n - 1) % 400) + 1)::text,
          CASE
            WHEN s.n <= 400
              THEN $2 || '_observation_' || s.n::text
            ELSE NULL
          END,
          $2 || '_condition_' || (((s.n - 1) % 300) + 1)::text,
          'Benchmark lab result ' || s.n::text,
          (10 + (s.n % 5))::numeric,
          'g/dL',
          '12.0 - 16.0',
          TIMESTAMP '2025-01-01 00:00:00' + s.n * INTERVAL '1 hour',
          TIMESTAMP '2025-01-01 00:00:00'
            + s.n * INTERVAL '1 hour' + INTERVAL '2 hours',
          'AI_EXTRACTED',
          'USER_CONFIRMED',
          CURRENT_TIMESTAMP
        FROM generate_series(1, $3::int) AS s(n)
      `,
      counts.laboratoryResults,
    );


    // Separate synthetic tenants simulate database growth.
    // Their records must never appear in the benchmark owner's timeline.
    const background = {
      users: 100,
      healthEventsPerUser: 2500,
      measurementsPerUser: 750,
      laboratoryResultsPerUser: 500,
    };

    const backgroundSourceRecords =
      background.users *
      (
        background.healthEventsPerUser +
        background.measurementsPerUser +
        background.laboratoryResultsPerUser
      );

    console.log('\nSeeding unrelated background tenants...');

    await client.query(`
      INSERT INTO "User"
        ("id", "email", "passwordHash", "createdAt", "updatedAt")
      SELECT
        $1 || '_bg_user_' || s.n::text,
        $1 || '_bg_' || s.n::text || '@benchmark.invalid',
        'benchmark-background-not-loginable',
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      FROM generate_series(1, $2::int) AS s(n)
    `, [prefix, background.users]);

    await client.query(`
      INSERT INTO "HealthEvent"
        ("id", "userId", "type", "title", "description",
         "occurredAt", "updatedAt")
      SELECT
        $1 || '_bg_event_' || u.n::text || '_' || e.n::text,
        $1 || '_bg_user_' || u.n::text,
        'OTHER',
        'Background health event ' || e.n::text,
        'Synthetic unrelated tenant record',
        TIMESTAMP '2025-01-01 00:00:00'
          + ((u.n::bigint * $3::bigint + e.n::bigint) % 200000)
            * INTERVAL '1 minute',
        CURRENT_TIMESTAMP
      FROM generate_series(1, $2::int) AS u(n)
      CROSS JOIN generate_series(1, $3::int) AS e(n)
    `, [prefix, background.users, background.healthEventsPerUser]);

    console.log(
      `Seeded background HealthEvent: ${
        background.users * background.healthEventsPerUser
      }`
    );

    await client.query(`
      INSERT INTO "Measurement"
        ("id", "userId", "type", "value", "unit", "measuredAt")
      SELECT
        $1 || '_bg_measurement_' || u.n::text || '_' || m.n::text,
        $1 || '_bg_user_' || u.n::text,
        'WEIGHT',
        (50 + (m.n % 40))::numeric,
        'kg',
        TIMESTAMP '2025-01-01 00:00:00'
          + ((u.n::bigint * $3::bigint + m.n::bigint) % 100000)
            * INTERVAL '1 hour'
      FROM generate_series(1, $2::int) AS u(n)
      CROSS JOIN generate_series(1, $3::int) AS m(n)
    `, [prefix, background.users, background.measurementsPerUser]);

    console.log(
      `Seeded background Measurement: ${
        background.users * background.measurementsPerUser
      }`
    );

    await client.query(`
      INSERT INTO "LaboratoryResult"
        ("id", "userId", "testName", "value", "unit",
         "referenceRange", "collectedAt", "reportedAt", "updatedAt")
      SELECT
        $1 || '_bg_lab_' || u.n::text || '_' || l.n::text,
        $1 || '_bg_user_' || u.n::text,
        'Background laboratory test ' || l.n::text,
        (10 + (l.n % 5))::numeric,
        'g/dL',
        '12.0 - 16.0',
        TIMESTAMP '2025-01-01 00:00:00'
          + ((u.n::bigint * $3::bigint + l.n::bigint) % 100000)
            * INTERVAL '1 hour',
        TIMESTAMP '2025-01-01 00:00:00'
          + ((u.n::bigint * $3::bigint + l.n::bigint) % 100000)
            * INTERVAL '1 hour' + INTERVAL '2 hours',
        CURRENT_TIMESTAMP
      FROM generate_series(1, $2::int) AS u(n)
      CROSS JOIN generate_series(1, $3::int) AS l(n)
    `, [prefix, background.users, background.laboratoryResultsPerUser]);

    console.log(
      `Seeded background LaboratoryResult: ${
        background.users * background.laboratoryResultsPerUser
      }`
    );

    console.log('\nSEED SUMMARY');
    console.log({
      targetOwnerSourceRecords: totalSourceRecords,
      backgroundUsers: background.users,
      backgroundSourceRecords,
      totalSyntheticSourceRecords:
        totalSourceRecords + backgroundSourceRecords,
      expectedTargetOwnerEventsWithoutPredictions:
        expectedEventsWithoutPredictions,
      expectedTargetOwnerEventsWithPredictions:
        expectedEventsWithPredictions,
    });

    // Refresh planner statistics within this transaction.
    await client.query('SAVEPOINT before_benchmark_analyze');

    try {
      await client.query(`
        ANALYZE
          "HealthEvent",
          "MedicalCondition",
          "SymptomEntry",
          "CycleRecord",
          "CyclePrediction",
          "Medication",
          "MedicationSchedule",
          "MedicationDoseLog",
          "MedicationReaction",
          "Measurement",
          "LaboratoryResult",
          "MedicalDocument",
          "DocumentExtraction",
          "DocumentObservation",
          "DocumentObservationReview"
      `);

      await client.query('RELEASE SAVEPOINT before_benchmark_analyze');
      console.log('\nPlanner statistics refreshed inside benchmark transaction.');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT before_benchmark_analyze');
      await client.query('RELEASE SAVEPOINT before_benchmark_analyze');

      console.warn(
        '\nANALYZE unavailable; continuing with existing planner statistics:',
        error.message,
      );
    }

    const scenarios = [
      {
        name: 'normal_timeline_predictions_excluded',
        includePredictions: false,
        expectedEvents: expectedEventsWithoutPredictions,
      },
      {
        name: 'expanded_timeline_predictions_included',
        includePredictions: true,
        expectedEvents: expectedEventsWithPredictions,
      },
    ];

    for (const scenario of scenarios) {
      console.log(`\n\n========== ${scenario.name} ==========`);

      const query = buildHealthTimelineQuery({
        actorId: userId,
        filters: {},
        cursor: null,
        limit: PAGE_SIZE,
        includePredictions: scenario.includePredictions,
      });

      console.log('Parameterized production query:', {
        sqlLength: query.text.length,
        parameterCount: query.values.length,
        pageSize: PAGE_SIZE,
        expectedLogicalTimelineEvents: scenario.expectedEvents,
      });

      const explain = await client.query({
        text: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.text}`,
        values: query.values,
      });

      const rawPlan = explain.rows[0]['QUERY PLAN'];
      const planDocument = Array.isArray(rawPlan)
        ? rawPlan[0]
        : JSON.parse(rawPlan)[0];

      console.log('\nPOSTGRESQL EXECUTION PLAN');
      console.log(JSON.stringify({
        planningTimeMs: planDocument['Planning Time'],
        executionTimeMs: planDocument['Execution Time'],
        nodes: summarizePlan(planDocument.Plan),
      }, null, 2));

      // The EXPLAIN run warms the cache. These measurements are
      // intentionally reported as warm-cache query timings.
      for (let i = 0; i < WARMUP_RUNS; i++) {
        await client.query({
          text: query.text,
          values: query.values,
        });
      }

      const durations = [];
      let returnedRows = 0;

      for (let i = 0; i < MEASURED_RUNS; i++) {
        const startedAt = performance.now();

        const result = await client.query({
          text: query.text,
          values: query.values,
        });

        durations.push(performance.now() - startedAt);
        returnedRows = result.rows.length;
      }

      const mean = durations.reduce((sum, value) => sum + value, 0)
        / durations.length;

      console.log('\nWARM-CACHE QUERY TIMINGS');
      console.log({
        warmupRuns: WARMUP_RUNS,
        measuredRuns: MEASURED_RUNS,
        returnedRowsPerPage: returnedRows,
        medianMs: Number(percentile(durations, 0.50).toFixed(3)),
        p95Ms: Number(percentile(durations, 0.95).toFixed(3)),
        meanMs: Number(mean.toFixed(3)),
        minMs: Number(Math.min(...durations).toFixed(3)),
        maxMs: Number(Math.max(...durations).toFixed(3)),
      });
    }


    // Date-filtered timeline: exercise owner/date predicates.
    const dateFrom = '2025-02-01T00:00:00.000Z';
    const dateTo = '2025-03-01T00:00:00.000Z';

    const dateFilteredQuery = buildHealthTimelineQuery({
      actorId: userId,
      filters: {
        from: dateFrom,
        to: dateTo,
      },
      cursor: null,
      limit: PAGE_SIZE,
      includePredictions: false,
    });

    const dateProbe = await client.query({
      text: dateFilteredQuery.text,
      values: dateFilteredQuery.values,
    });

    if (dateProbe.rows.length === 0) {
      throw new Error('Date-filter benchmark returned no records.');
    }

    for (const row of dateProbe.rows) {
      const timestamp = new Date(row.occurredAt).getTime();

      if (
        timestamp < new Date(dateFrom).getTime() ||
        timestamp > new Date(dateTo).getTime()
      ) {
        throw new Error('Date-filter benchmark returned an out-of-range event.');
      }
    }

    console.log('\nDate-filter correctness probe passed:', {
      from: dateFrom,
      to: dateTo,
      returnedRows: dateProbe.rows.length,
    });

    await benchmarkAdditionalQuery(
      client,
      'date_filtered_timeline',
      dateFilteredQuery,
    );

    // Fetch page one and construct the exact production keyset boundary.
    const firstPageQuery = buildHealthTimelineQuery({
      actorId: userId,
      filters: {},
      cursor: null,
      limit: PAGE_SIZE,
      includePredictions: false,
    });

    const firstPage = await client.query({
      text: firstPageQuery.text,
      values: firstPageQuery.values,
    });

    if (firstPage.rows.length !== PAGE_SIZE + 1) {
      throw new Error(
        `Expected ${PAGE_SIZE + 1} first-page rows, got ${firstPage.rows.length}.`,
      );
    }

    const visibleFirstPage = firstPage.rows.slice(0, PAGE_SIZE);
    const boundary = visibleFirstPage[visibleFirstPage.length - 1];
    const expectedNextRow = firstPage.rows[PAGE_SIZE];

    const cursor = {
      version: 1,
      ownerId: userId,
      filterKey: 'benchmark-unfiltered-pagination',
      occurredAt: new Date(boundary.occurredAt).toISOString(),
      type: boundary.type,
      sourceId: boundary.sourceId,
    };

    const secondPageQuery = buildHealthTimelineQuery({
      actorId: userId,
      filters: {},
      cursor,
      limit: PAGE_SIZE,
      includePredictions: false,
    });

    const secondPageProbe = await client.query({
      text: secondPageQuery.text,
      values: secondPageQuery.values,
    });

    if (secondPageProbe.rows.length === 0) {
      throw new Error('Cursor second-page benchmark returned no records.');
    }

    const rowKey = (row) => `${row.type}:${row.sourceId}`;

    if (
      rowKey(secondPageProbe.rows[0]) !== rowKey(expectedNextRow)
    ) {
      throw new Error(
        'Cursor pagination did not continue at the expected next record.',
      );
    }

    const firstPageIds = new Set(
      visibleFirstPage.map(rowKey),
    );

    for (const row of secondPageProbe.rows.slice(0, PAGE_SIZE)) {
      if (firstPageIds.has(rowKey(row))) {
        throw new Error('Duplicate record detected across adjacent pages.');
      }
    }

    console.log('\nCursor pagination correctness probe passed:', {
      pageSize: PAGE_SIZE,
      firstPageLastRecord: rowKey(boundary),
      secondPageFirstRecord: rowKey(secondPageProbe.rows[0]),
      expectedNextRecord: rowKey(expectedNextRow),
      duplicateRecords: 0,
    });

    await benchmarkAdditionalQuery(
      client,
      'cursor_based_second_page',
      secondPageQuery,
    );

    console.log('\nBenchmark completed. Rolling back all synthetic data...');
  } finally {
    if (inTransaction) {
      await client.query('ROLLBACK');
      console.log('ROLLBACK complete: synthetic benchmark data removed.');
    }

    if (connected) {
      await client.end();
    }
  }
}

main().catch((error) => {
  console.error('\nBENCHMARK FAILED');
  console.error(error);
  process.exitCode = 1;
});
