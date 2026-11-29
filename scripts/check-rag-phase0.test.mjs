import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isProbeDatabase,
  validateEmbeddings,
  validateProposal,
} from './check-rag-phase0.mjs';

const id = '0123456789abcdef01234567';
const courses = [{ id }];
const valid = () => ({
  summary: 'Provisional roadmap.',
  stages: [
    {
      title: 'Learn APIs',
      courseId: id,
      reason: 'Relevant published metadata.',
      sourceId: `course:${id}`,
      completionType: 'COURSE_COMPLETED',
    },
  ],
  missingCoverage: [],
});

test('accepts a grounded proposal and rejects fabricated IDs, citations and duplicate stages', () => {
  assert.deepEqual(validateProposal(valid(), courses), valid());
  const invented = valid();
  invented.stages[0].courseId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  assert.throws(() => validateProposal(invented, courses));
  const source = valid();
  source.stages[0].sourceId = 'course:wrong';
  assert.throws(() => validateProposal(source, courses));
  const duplicate = valid();
  duplicate.stages.push({ ...duplicate.stages[0] });
  assert.throws(() => validateProposal(duplicate, courses));
});

test('rejects unknown output fields, empty stages and invented completion rules', () => {
  assert.throws(() => validateProposal({ ...valid(), score: 90 }, courses));
  assert.throws(() => validateProposal({ ...valid(), stages: [] }, courses));
  const criteria = valid();
  criteria.stages[0].completionType = 'MASTERED';
  assert.throws(() => validateProposal(criteria, courses));
});

test('validates finite nonzero vectors with consistent dimensions and counts', () => {
  assert.equal(
    validateEmbeddings(
      [
        [0, 1],
        [1, 0],
      ],
      2,
    ),
    2,
  );
  for (const [vectors, count] of [
    [[], 1],
    [[[0, 0]], 1],
    [[[NaN, 1]], 1],
    [[[1, Infinity]], 1],
    [[[1], [1, 2]], 2],
    [[[1, '2']], 1],
  ]) {
    assert.throws(() => validateEmbeddings(vectors, count));
  }
});

test('cleanup only accepts a generated temporary database name', () => {
  const name = 'codenest_rag_probe_0123456789abcdef';
  assert(isProbeDatabase(name));
  assert(Buffer.byteLength(name) <= 38);
  for (const name of [
    'codenest',
    'admin',
    'codenest_rag_probe_',
    'codenest_rag_probe_production',
  ])
    assert(!isProbeDatabase(name));
});
