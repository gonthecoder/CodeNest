import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const requireApi = createRequire(
  new URL('../apps/api/package.json', import.meta.url),
);
requireApi('ts-node').register({
  project: fileURLToPath(new URL('../apps/api/tsconfig.json', import.meta.url)),
});
requireApi('reflect-metadata');
const { createConnection } = requireApi('mongoose');
const { ConfigService } = requireApi('@nestjs/config');
const { CourseSchema } = requireApi('./src/courses/schemas/course.schema.ts');
const { TagSchema } = requireApi('./src/database/schemas/tag.schema.ts');
const { CourseKnowledgeSchema } = requireApi(
  './src/learning-roadmap/schemas/course-knowledge.schema.ts',
);
const { CourseCatalogService } = requireApi(
  './src/learning-roadmap/services/course-catalog.service.ts',
);
const { LearningSourcesService } = requireApi(
  './src/learning-roadmap/services/learning-sources.service.ts',
);
const { OllamaProvider } = requireApi(
  './src/learning-roadmap/providers/ollama.provider.ts',
);

async function main() {
  assert(process.env.MONGODB_URI, 'MONGODB_URI is required');
  const connection = await createConnection(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 15000,
    autoIndex: false,
    autoCreate: false,
  }).asPromise();
  try {
    const catalog = new CourseCatalogService(
      connection.model('Course', CourseSchema),
      connection.model('Tag', TagSchema),
    );
    const knowledge = connection.model(
      'CourseKnowledge',
      CourseKnowledgeSchema,
    );
    const provider = new OllamaProvider(new ConfigService());
    // Synthetic learner only: this read-only smoke check never loads or writes a real account.
    const context = {
      forUser: async () => ({
        goal: null,
        declaredLevel: 'beginner',
        assessment: {
          evidenceWindow: 'ALL_TIME',
          attemptCount: 0,
          averageScore: null,
        },
        topics: [],
        courses: [],
      }),
    };
    const user = {
      id: '0'.repeat(24),
      role: 'student',
      email: 'synthetic@example.test',
    };
    const service = new LearningSourcesService(
      context,
      catalog,
      provider,
      knowledge,
    );
    const liveSources = await catalog.approvedSources();
    assert.equal(
      liveSources.length,
      4,
      'The four reviewed demo sources must still be available',
    );
    const cases = [];
    for (const [query, expectedTitle] of [
      ['Build Node.js REST APIs with MongoDB and testing', 'Node.js REST APIs'],
      ['Build React interfaces with JavaScript', 'React Interfaces that Work'],
      ['Tôi muốn học backend Node.js', 'Node.js REST APIs'],
      ['Learn Python programming', null],
      ['Tôi muốn học lập trình Python', null],
      ['Learn Java programming', null],
      ['Learn C++ programming', null],
    ]) {
      const start = performance.now();
      const result = await service.forUser(user, query);
      assert.equal(
        result.mode,
        'VECTOR',
        'Run pnpm rag:index and wait for Atlas ingestion before this smoke check',
      );
      assert.equal(result.fallbackReason, null);
      if (expectedTitle) {
        assert.equal(result.sources[0]?.title, expectedTitle);
        assert.equal(result.coverage, 'PARTIAL_METADATA_ONLY');
      } else {
        assert.equal(result.coverage, 'NO_MATCH');
        assert.equal(result.sources.length, 0);
      }
      for (const source of result.sources) {
        assert(
          liveSources.some(
            (s) =>
              s.metadata.courseId === source.courseId &&
              s.metadataHash === source.metadataHash,
          ),
        );
        assert(
          !/placeholder|storagePath|transcript|tutorId/i.test(source.excerpt),
        );
      }
      const item = {
        query,
        status: 'PASS',
        wallMs: Math.round(performance.now() - start),
        matches: result.sources.map(
          ({ courseId, title, semanticScore, rankingScore }) => ({
            courseId,
            title,
            semanticScore,
            rankingScore,
          }),
        ),
      };
      cases.push(item);
      console.log(JSON.stringify(item));
    }
    const offline = new LearningSourcesService(
      context,
      catalog,
      new OllamaProvider(
        new ConfigService({ RAG_BASE_URL: 'http://127.0.0.1:1' }),
      ),
      knowledge,
    );
    const fallback = await offline.forUser(user, 'React');
    assert.equal(fallback.mode, 'RULE_BASED');
    assert.equal(fallback.fallbackReason, 'PROVIDER_UNAVAILABLE');
    assert(
      fallback.sources.some((s) => s.title === 'React Interfaces that Work'),
    );
    assert.equal(
      (await offline.forUser(user, 'Learn Python programming')).coverage,
      'NO_MATCH',
    );
    const incompatible = new LearningSourcesService(
      context,
      catalog,
      {
        embed: async (texts) => {
          const result = await provider.embed(texts);
          return {
            ...result,
            space: { ...result.space, key: result.space.key + '/unindexed' },
          };
        },
      },
      knowledge,
    );
    assert.equal(
      (await incompatible.forUser(user, 'React')).fallbackReason,
      'INDEX_NOT_READY',
    );
    const generated = await provider.generate(
      [{ role: 'user', content: 'Return JSON with ok set to true.' }],
      {
        type: 'object',
        properties: { ok: { type: 'boolean', enum: [true] } },
        required: ['ok'],
        additionalProperties: false,
      },
    );
    assert.deepEqual(generated, { ok: true });
    const report = {
      status: 'PASS',
      checkedAt: new Date().toISOString(),
      contentPolicy: 'PUBLIC_METADATA_ONLY',
      cases,
      offlineFallback: 'PASS',
      incompatibleModelFallback: 'PASS',
      structuredGeneration: 'PASS',
    };
    await mkdir('test-results/rag-phase2', { recursive: true });
    await writeFile(
      'test-results/rag-phase2/latest.json',
      JSON.stringify(report, null, 2) + '\n',
    );
    console.log(
      JSON.stringify({
        status: 'PASS',
        report: 'test-results/rag-phase2/latest.json',
      }),
    );
  } finally {
    await connection.close();
  }
}

main().catch((error) => {
  console.error(
    JSON.stringify({
      status: 'FAIL',
      error: error.name,
      code: error.code ?? null,
      ...(error.name === 'AssertionError' ? { check: error.message } : {}),
    }),
  );
  process.exitCode = 1;
});
