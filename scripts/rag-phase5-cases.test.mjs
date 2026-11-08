import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluationCases,
  learnerFixture,
  retrievalMetrics,
  courseIds,
  median,
} from './rag-phase5-cases.mjs';

test('latency median handles even samples without mutating observations', () => {
  const values = [9, 1, 4, 2];
  assert.equal(median(values), 3);
  assert.equal(median([9, 1, 2]), 2);
  assert.equal(median([]), null);
  assert.deepEqual(values, [9, 1, 4, 2]);
});

test('evaluation labels cover 15 distinct cases with supported, absent, partial and hostile requests', () => {
  assert.equal(evaluationCases.length, 15);
  assert.equal(new Set(evaluationCases.map((c) => c.id)).size, 15);
  assert.equal(evaluationCases.filter((c) => c.noMatch).length, 3);
  assert(evaluationCases.some((c) => c.missingTechnology));
  assert.equal(evaluationCases.filter((c) => c.routeOnly).length, 2);
  for (const item of evaluationCases)
    for (const key of item.relevant || []) assert(courseIds[key]);
});
test('zero and mixed retakes are preserved and absent evidence remains null', () => {
  const catalog = [
    {
      metadata: {
        tags: [
          { id: 'js', slug: 'javascript', name: 'JavaScript' },
          { id: 'react', slug: 'react', name: 'React' },
        ],
      },
    },
  ];
  const zero = learnerFixture(
    evaluationCases.find((c) => c.id === 'javascript-zero'),
    catalog,
  );
  assert.equal(zero.assessment.averageScore, 0);
  assert.equal(zero.topics[0].performance.averageScore, 0);
  const retake = learnerFixture(
    evaluationCases.find((c) => c.id === 'react-retake'),
    catalog,
  );
  assert.equal(retake.assessment.averageScore, 50);
  assert.equal(retake.topics[0].performance.latestScore, 100);
  assert.equal(
    learnerFixture(evaluationCases[0], catalog).assessment.averageScore,
    null,
  );
});
test('unsupported cases never inflate retrieval metrics; supported misses are counted', () => {
  assert.equal(
    retrievalMetrics(
      [],
      evaluationCases.find((c) => c.noMatch),
    ),
    null,
  );
  assert.equal(
    retrievalMetrics([courseIds.react], evaluationCases[0]).primaryHitAt3,
    false,
  );
  assert.equal(
    retrievalMetrics([courseIds.react, courseIds.node], evaluationCases[0])
      .precisionAtReturned3,
    0.5,
  );
});
