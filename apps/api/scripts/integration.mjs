// Runs every real-MongoDB integration check against one disposable local replica set.
// Each check keeps its own guard; this script only derives the database names they require.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.env.INTEGRATION_TEST_MONGODB_URI ?? '';
const match = /^mongodb:\/\/127\.0\.0\.1:(\d+)\/?\?replicaSet=([\w-]+)$/.exec(
  base,
);
if (!match) {
  console.error(
    'Set INTEGRATION_TEST_MONGODB_URI to a disposable local replica set, e.g. ' +
      'mongodb://127.0.0.1:27117/?replicaSet=rs0 (see docs/TESTING.md).',
  );
  process.exit(1);
}
const [, port, replicaSet] = match;
const uri = (database) =>
  `mongodb://127.0.0.1:${port}/${database}?replicaSet=${replicaSet}`;
const hex = () => randomBytes(6).toString('hex');

const checks = [
  [
    'public-course-security',
    'COURSE_SECURITY_TEST_MONGODB_URI',
    uri('codenest_test_course_security'),
  ],
  [
    'courses.payment-transaction',
    'REFACTOR_TEST_MONGODB_URI',
    uri('codenest_refactor_test_base'),
  ],
  [
    'student-reviews',
    'STUDENT_REVIEW_TEST_MONGODB_URI',
    uri(`codenest_test_student_reviews_${hex()}`),
  ],
  [
    'tutor-analytics',
    'TUTOR_ANALYTICS_TEST_MONGODB_URI',
    uri(`codenest_test_tutor_analytics_${hex()}`),
  ],
];

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tsNode = createRequire(import.meta.url).resolve('ts-node/dist/bin.js');
const failed = [];
for (const [name, variable, value] of checks) {
  console.log(`\n== ${name}`);
  const run = spawnSync(
    process.execPath,
    [tsNode, `src/courses/${name}.integration.ts`],
    {
      cwd: apiRoot,
      stdio: 'inherit',
      env: { ...process.env, [variable]: value },
    },
  );
  if (run.status !== 0) failed.push(name);
}
if (failed.length) {
  console.error(`\nFAILED: ${failed.join(', ')}`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} integration checks passed.`);
