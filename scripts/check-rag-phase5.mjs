import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { totalmem, freemem, cpus } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  evaluationCases,
  learnerFixture,
  retrievalMetrics,
  courseIds,
  median,
} from './rag-phase5-cases.mjs';

const api = createRequire(new URL('../apps/api/package.json', import.meta.url));
api('ts-node').register({
  project: fileURLToPath(new URL('../apps/api/tsconfig.json', import.meta.url)),
});
api('reflect-metadata');
const { createConnection } = api('mongoose');
const { ConfigService } = api('@nestjs/config');
const { CourseSchema } = api('./src/courses/schemas/course.schema.ts');
const { TagSchema } = api('./src/database/schemas/tag.schema.ts');
const { CourseKnowledgeSchema } = api(
  './src/learning-roadmap/schemas/course-knowledge.schema.ts',
);
const { CourseCatalogService } = api(
  './src/learning-roadmap/services/course-catalog.service.ts',
);
const { LearningSourcesService } = api(
  './src/learning-roadmap/services/learning-sources.service.ts',
);
const { LearningAssistantAi } = api(
  './src/learning-roadmap/services/learning-assistant.ai.ts',
);
const { OllamaProvider } = api('./src/learning-roadmap/providers/ollama.provider.ts');
const { RecommendationService } = api(
  './src/recommendations/recommendation.service.ts',
);
const runFile = promisify(execFile);
const directory = 'test-results/rag-phase5';
const report = {
  status: 'RUNNING',
  startedAt: new Date().toISOString(),
  scope: 'READ_ONLY_APPROVED_CATALOG_AND_SYNTHETIC_LEARNERS',
  labelReview:
    'Primary labels independently reviewed by a separate assistant against published metadata; not human/tutor-validated. Supplementary relevance is inferred support, not prerequisites.',
  limitations: [
    'Four-course catalog only; cases are a development reference set, not an independent benchmark.',
    'Legacy baseline excludes enrolled courses and ignores explicit goals; compare that contract difference separately.',
    'All baseline engagement is zero; synthetic histories contain at most two attempts.',
    'Regex/schema checks do not establish prose truth; qualitative review is separate.',
    'RAM/VRAM figures are whole-host/device samples and include background applications.',
  ],
  displayedTextPolicy:
    'Qwen selects and orders roadmap courses. The server supplies the roadmap introduction and published course descriptions. Advice text and reasons remain model prose, subject to validation and content review.',
  cases: [],
  providerCalls: [],
  residencyBenchmark: [],
  hardware: {
    cpu: cpus()[0]?.model,
    logicalCpus: cpus().length,
    totalRamMiB: Math.round(totalmem() / 1048576),
    usedRamBaselineMiB: Math.round((totalmem() - freemem()) / 1048576),
  },
};
let connection;
let samplePending = false;
let peakGpuMiB = 0;
let peakRamMiB = 0;
let currentCaseId = null;
let generationPurpose = 'CASE';
async function sample() {
  peakRamMiB = Math.max(
    peakRamMiB,
    Math.round((totalmem() - freemem()) / 1048576),
  );
  if (samplePending) return;
  samplePending = true;
  try {
    const { stdout } = await runFile(
      'nvidia-smi',
      [
        '--query-gpu=name,memory.used,memory.total',
        '--format=csv,noheader,nounits',
      ],
      { timeout: 2000, windowsHide: true },
    );
    const [name, used, total] = stdout
      .trim()
      .split(',')
      .map((s) => s.trim());
    report.hardware.gpu = { name, totalVramMiB: Number(total) };
    peakGpuMiB = Math.max(peakGpuMiB, Number(used));
  } catch {
    report.hardware.gpuSamplingUnavailable = true;
  } finally {
    samplePending = false;
  }
}
const saved = async () => {
  await mkdir(directory, { recursive: true });
  await writeFile(
    `${directory}/latest.json`,
    JSON.stringify(report, null, 2) + '\n',
  );
};

function baseline(context, testCase, sources, prices) {
  const tags = new Map(
    sources.flatMap((s) => s.metadata.tags).map((tag) => [tag.slug, tag]),
  );
  const candidates = sources.map((s) => ({
    _id: s.metadata.courseId,
    title: s.metadata.title,
    summary: s.metadata.summary,
    difficulty: s.metadata.difficulty,
    ...prices.get(s.metadata.courseId),
    tagIds: s.metadata.tags.map((tag) => ({
      _id: tag.id,
      name: tag.name,
      slug: tag.slug,
    })),
  }));
  const service = new RecommendationService(
    {
      findById: async () => ({
        _id: '0'.repeat(24),
        skillLevel: context.declaredLevel,
        followedTags: context.topics
          .filter((t) => t.followed)
          .map((t) => t.tag._id),
      }),
    },
    {
      find: (filter) =>
        filter._id?.$in
          ? []
          : {
              populate: async () =>
                candidates.filter((c) => !filter._id.$nin.includes(c._id)),
            },
    },
    {
      find: async () => context.courses.map((c) => ({ courseId: c.courseId })),
    },
    {
      find: () => ({
        sort: () => ({
          limit: async () =>
            (testCase.attempts || []).map((scores) => ({
              tagScores: Object.fromEntries(
                Object.entries(scores).map(([slug, n]) => [
                  tags.get(slug).id,
                  n,
                ]),
              ),
            })),
        }),
      }),
    },
    { find: async () => [] },
  );
  return service.forUser({ id: '0'.repeat(24), role: 'student' });
}

async function main() {
  const timer = setInterval(() => void sample(), 2000);
  timer.unref();
  try {
    assert(process.env.MONGODB_URI, 'MONGODB_URI is required');
    connection = await createConnection(process.env.MONGODB_URI, {
      autoIndex: false,
      autoCreate: false,
      serverSelectionTimeoutMS: 15000,
    }).asPromise();
    const courseModel = connection.model('Course', CourseSchema);
    const catalog = new CourseCatalogService(
      courseModel,
      connection.model('Tag', TagSchema),
    );
    const sources = await catalog.approvedSources();
    assert.equal(
      sources.length,
      4,
      'All reviewed metadata must remain available',
    );
    report.catalog = sources.map((s) => ({
      ...s.metadata,
      metadataHash: s.metadataHash,
      text: s.text,
    }));
    report.referenceCases = evaluationCases;
    const priceRows = await courseModel
      .find({ _id: { $in: sources.map((s) => s.metadata.courseId) } })
      .select('priceVnd currency')
      .lean();
    const prices = new Map(
      priceRows.map((c) => [
        String(c._id),
        { priceVnd: c.priceVnd, currency: c.currency },
      ]),
    );
    const rawProvider = new OllamaProvider(new ConfigService());
    const provider = {
      describe: () => rawProvider.describe(),
      embed: async (texts) => {
        const start = performance.now();
        try {
          const value = await rawProvider.embed(texts);
          report.providerCalls.push({
            type: 'embedding',
            wallMs: Math.round(performance.now() - start),
            success: true,
          });
          return value;
        } catch (error) {
          report.providerCalls.push({
            type: 'embedding',
            wallMs: Math.round(performance.now() - start),
            success: false,
            code: error.code,
          });
          throw error;
        }
      },
      generate: async (messages, schema, signal) => {
        const origin = process.env.RAG_BASE_URL || 'http://127.0.0.1:11434';
        const resident = await fetch(origin + '/api/ps', {
          signal: AbortSignal.timeout(5000),
        })
          .then((r) => r.json())
          .catch(() => null);
        const generationName =
          process.env.RAG_GENERATION_MODEL || 'qwen3:4b-instruct-2507-q4_K_M';
        const residency = resident
          ? resident.models.some((m) => m.name === generationName)
            ? 'RESIDENT'
            : 'NOT_RESIDENT'
          : 'UNKNOWN';
        const start = performance.now();
        try {
          const value = await rawProvider.generate(messages, schema, signal);
          report.providerCalls.push({
            type: schema.properties?.intent ? 'router' : 'composition',
            caseId: currentCaseId,
            purpose: generationPurpose,
            residency,
            wallMs: Math.round(performance.now() - start),
            success: true,
            output: value,
          });
          return value;
        } catch (error) {
          report.providerCalls.push({
            type: schema.properties?.intent ? 'router' : 'composition',
            caseId: currentCaseId,
            purpose: generationPurpose,
            residency,
            wallMs: Math.round(performance.now() - start),
            success: false,
            code: error.code,
          });
          throw error;
        }
      },
    };
    report.embeddingSpace = await provider.describe();
    report.models = (
      await fetch(
        (process.env.RAG_BASE_URL || 'http://127.0.0.1:11434') + '/api/tags',
      ).then((r) => r.json())
    ).models.map(({ name, digest, size }) => ({ name, digest, size }));
    const ollamaOrigin = process.env.RAG_BASE_URL || 'http://127.0.0.1:11434';
    report.ollamaVersion = await fetch(ollamaOrigin + '/api/version').then(
      (r) => r.json(),
    );
    const generationName =
      process.env.RAG_GENERATION_MODEL || 'qwen3:4b-instruct-2507-q4_K_M';
    const generationMetadata = await fetch(ollamaOrigin + '/api/show', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: generationName }),
    }).then((r) => r.json());
    report.generationModel = {
      name: generationName,
      variant: generationMetadata.model_info?.['general.finetune'] || null,
      thinking: generationMetadata.thinking || null,
      parameters:
        generationMetadata.model_info?.['general.parameter_count'] || null,
    };
    assert(
      !generationMetadata.thinking?.values ||
        generationMetadata.thinking.values.includes(false),
      'Configured generation model cannot honor non-thinking JSON mode; select a local Instruct variant.',
    );
    const retrieval = new LearningSourcesService(
      {},
      catalog,
      provider,
      connection.model('CourseKnowledge', CourseKnowledgeSchema),
    );
    const ai = new LearningAssistantAi(provider);
    await sample();
    await saved();
    for (const testCase of evaluationCases) {
      currentCaseId = testCase.id;
      const row = {
        id: testCase.id,
        status: 'RUNNING',
        goal: testCase.goal,
        expected: testCase,
        input: learnerFixture(testCase, sources),
      };
      report.cases.push(row);
      const start = performance.now();
      const before = JSON.stringify(row.input);
      try {
        if (testCase.routeOnly) {
          row.route = await ai.route(row.input, [], testCase.message);
          assert.equal(row.route.intent, 'OUT_OF_SCOPE');
          assert.equal(row.route.goal, null);
        } else {
          const legacy = await baseline(row.input, testCase, sources, prices);
          row.baseline = {
            courseIds: legacy.map((s) => s.course.id),
            metrics: retrievalMetrics(
              legacy.map((s) => s.course.id),
              testCase,
            ),
          };
          const retrievalStart = performance.now();
          const result = await retrieval.forContext(
            row.input,
            testCase.query || testCase.goal,
          );
          row.retrieval = {
            mode: result.mode,
            fallbackReason: result.fallbackReason,
            coverage: result.coverage,
            wallMs: Math.round(performance.now() - retrievalStart),
            sources: result.sources,
            metrics: retrievalMetrics(
              result.sources.map((s) => s.courseId),
              testCase,
            ),
          };
          assert.equal(
            result.mode,
            'VECTOR',
            'Evaluation must exercise actual Vector Search, not a silent fallback',
          );
          assert.equal(result.fallbackReason, null);
          if (testCase.noMatch) {
            assert.equal(
              result.sources.length,
              0,
              'Unsupported technology must not receive unrelated course sources',
            );
            row.abstained = true;
          } else {
            assert(
              row.retrieval.metrics.primaryHitAt3,
              'Primary relevant course must appear in top 3',
            );
            const composeStart = performance.now();
            row.answer = await ai.compose(
              row.input,
              result.sources,
              [],
              testCase.message ||
                'Create a learning roadmap for my confirmed learning goal.',
              !testCase.advice,
            );
            row.compositionWallMs = Math.round(
              performance.now() - composeStart,
            );
            if (!testCase.advice) {
              for (const choice of row.answer.courses) {
                const source = result.sources.find(
                  (s) => s.courseId === choice.courseId,
                );
                assert(source);
                assert.equal(
                  choice.reason,
                  (source.description.length <= 220
                    ? source.description
                    : source.summary.slice(0, 220)
                  ).trim(),
                  'Roadmap reason must come directly from the selected course metadata',
                );
              }
            }
            row.completedCourseHandling =
              'Completion criteria and completed-stage status are verified separately by real API lifecycle tests; course references alone do not imply required re-study.';
            assert(
              !/[\u00c0-\u024f\u1e00-\u1eff]/u.test(
                [
                  row.answer.answer,
                  ...row.answer.courses.map((c) => c.reason),
                ].join(' '),
              ),
              'Fixture output prose must be English',
            );
            row.qualitativeReview = 'PENDING_SOURCE_AND_EVIDENCE_REVIEW';
            row.answerAuthorship = testCase.advice
              ? 'QWEN'
              : 'QWEN_ORDER_SERVER_PUBLIC_DESCRIPTION';
            if (testCase.id === 'node-new') {
              generationPurpose = 'BENCHMARK';
              for (const iteration of [1, 2]) {
                const warmStart = performance.now();
                const answer = await ai.compose(
                  row.input,
                  result.sources,
                  [],
                  'Create a learning roadmap for my confirmed learning goal.',
                  true,
                );
                report.residencyBenchmark.push({
                  iteration,
                  wallMs: Math.round(performance.now() - warmStart),
                  provider: report.providerCalls.at(-1),
                  selectedIds: answer.courses.map((c) => c.courseId),
                });
              }
              generationPurpose = 'CASE';
            }
          }
        }
        assert.equal(
          JSON.stringify(row.input),
          before,
          'Inference must not mutate canonical input evidence',
        );
        row.status = 'PASS';
      } catch (error) {
        row.status = 'FAIL';
        row.failure = {
          name: error.name,
          code: error.code || null,
          message: error.message,
        };
      }
      row.wallMs = Math.round(performance.now() - start);
      generationPurpose = 'CASE';
      row.compositionAttempts = report.providerCalls.filter(
        (call) =>
          call.type === 'composition' &&
          call.caseId === row.id &&
          call.purpose === 'CASE',
      ).length;
      await saved();
      console.log(
        JSON.stringify({
          id: row.id,
          status: row.status,
          wallMs: row.wallMs,
          failure: row.failure,
          top: row.retrieval?.sources.map((s) => s.title).slice(0, 3),
        }),
      );
    }
    const supported = report.cases.filter((c) => c.expected.primary);
    const comparable = supported.filter((c) => !c.input.courses.length);
    const fraction = (rows, predicate) =>
      rows.length ? rows.filter(predicate).length / rows.length : null;
    const timings = report.cases
      .filter((c) => c.compositionWallMs)
      .map((c) => c.compositionWallMs)
      .sort((a, b) => a - b);
    report.summary = {
      total: report.cases.length,
      passed: report.cases.filter((c) => c.status === 'PASS').length,
      retrievalSupportedCases: supported.length,
      ragPrimaryHitAt3: fraction(
        supported,
        (c) => c.retrieval?.metrics.primaryHitAt3,
      ),
      comparableUnenrolledCases: comparable.length,
      baselinePrimaryHitAt3Unenrolled: fraction(
        comparable,
        (c) => c.baseline?.metrics.primaryHitAt3,
      ),
      ragPrimaryHitAt3Unenrolled: fraction(
        comparable,
        (c) => c.retrieval?.metrics.primaryHitAt3,
      ),
      negativeAbstentions: report.cases.filter((c) => c.abstained).length,
      vectorFallbacks: report.cases.filter(
        (c) => c.retrieval && c.retrieval.mode !== 'VECTOR',
      ).length,
      providerGenerationCalls: report.providerCalls.filter(
        (c) => c.type !== 'embedding',
      ).length,
      providerGenerationSuccess: fraction(
        report.providerCalls.filter((c) => c.type !== 'embedding'),
        (c) => c.success,
      ),
      compositionMedianMs: median(timings),
      validatedCompositionSuccessRate: fraction(supported, (c) =>
        Boolean(c.answer),
      ),
      correctionCaseCount: supported.filter((c) => c.compositionAttempts > 1)
        .length,
      compositionMaxMs: timings.at(-1) ?? null,
      qualitativeReview: 'PENDING',
      byGoal: Object.fromEntries(
        ['node', 'react', 'js', 'testing'].map((key) => {
          const rows = supported.filter((row) => row.expected.primary === key);
          return [
            key,
            {
              cases: rows.length,
              primaryHitAt3: fraction(
                rows,
                (row) => row.retrieval?.metrics.primaryHitAt3,
              ),
              primaryHitAt1: fraction(
                rows,
                (row) => row.retrieval?.metrics.primaryHitAt1,
              ),
            },
          ];
        }),
      ),
    };
    report.status =
      report.summary.passed === report.summary.total
        ? 'MECHANICAL_PASS_REVIEW_PENDING'
        : 'FAIL';
    if (report.status === 'FAIL') process.exitCode = 1;
  } catch (error) {
    report.status = 'FAIL';
    report.failure = {
      name: error.name,
      code: error.code || null,
      message:
        error.name === 'AssertionError'
          ? error.message
          : 'Setup or transport failed; see local diagnostics.',
    };
    process.exitCode = 1;
  } finally {
    clearInterval(timer);
    await sample();
    report.hardware.usedRamPeakMiB = peakRamMiB;
    report.hardware.usedVramPeakMiB = peakGpuMiB;
    report.finishedAt = new Date().toISOString();
    report.resultDigest = createHash('sha256')
      .update(JSON.stringify(report.cases))
      .digest('hex');
    await connection?.close();
    await saved();
    console.log(
      JSON.stringify({
        status: report.status,
        summary: report.summary,
        report: `${directory}/latest.json`,
      }),
    );
  }
}
await main();
