import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const requireApi = createRequire(
  new URL('../apps/api/package.json', import.meta.url),
);
requireApi('ts-node').register({
  project: fileURLToPath(new URL('../apps/api/tsconfig.json', import.meta.url)),
  transpileOnly: true,
});
export const { auditCourse } = requireApi('./src/learning-roadmap/utils/catalog.ts');

async function main() {
  const require = createRequire(
    new URL('../apps/api/package.json', import.meta.url),
  );
  const { mongo } = require('mongoose');
  const manifest = JSON.parse(
    await readFile(
      new URL(
        '../apps/api/src/learning-roadmap/catalog-approval.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.equal(manifest.contentPolicy, 'PUBLIC_METADATA_ONLY');
  assert.equal(
    new Set(manifest.courses.map((c) => c.courseId)).size,
    manifest.courses.length,
  );
  for (const course of manifest.courses) {
    assert(/^[a-f0-9]{24}$/.test(course.courseId));
    assert(/^[a-f0-9]{64}$/.test(course.metadataHash));
  }
  assert(process.env.MONGODB_URI, 'MONGODB_URI is required');
  const client = new mongo.MongoClient(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 15000,
  });
  try {
    await client.connect();
    const db = client.db();
    const [courses, tags] = await Promise.all([
      db
        .collection('courses')
        .find(
          { status: 'published' },
          {
            projection: {
              title: 1,
              summary: 1,
              description: 1,
              difficulty: 1,
              status: 1,
              tagIds: 1,
              'modules.title': 1,
              'modules.lessons.title': 1,
              'modules.lessons.transcript': 1,
            },
          },
        )
        .sort({ _id: 1 })
        .toArray(),
      db
        .collection('tags')
        .find({}, { projection: { name: 1, slug: 1, active: 1 } })
        .toArray(),
    ]);
    const items = courses.map((course) =>
      auditCourse(course, tags, manifest.courses),
    );
    const byId = new Map(items.map((item) => [item.metadata.courseId, item]));
    const unavailableApprovedIds = manifest.courses
      .filter((item) => !byId.has(item.courseId))
      .map((item) => item.courseId);
    const demoCases = manifest.demoCases.map((item) => ({
      ...item,
      expectedSourcesApproved: item.expectedCourseIds.every(
        (id) => byId.get(id)?.status === 'APPROVED_METADATA_ONLY',
      ),
    }));
    const report = {
      checkedAt: new Date().toISOString(),
      contentPolicy: manifest.contentPolicy,
      summary: {
        published: items.length,
        approvedMetadataOnly: items.filter(
          (c) => c.status === 'APPROVED_METADATA_ONLY',
        ).length,
        unavailableApprovedIds,
      },
      courses: items,
      reviewNotes: manifest.reviewNotes,
      demoCases,
    };
    await mkdir('test-results/rag-phase1', { recursive: true });
    await writeFile(
      'test-results/rag-phase1/catalog-audit.json',
      JSON.stringify(report, null, 2) + '\n',
    );
    console.log(
      JSON.stringify({
        ...report.summary,
        contentPolicy: report.contentPolicy,
        report: 'test-results/rag-phase1/catalog-audit.json',
      }),
    );
    for (const item of items)
      console.log(
        JSON.stringify({
          course: item.metadata.title,
          status: item.status,
          issues: item.issues,
          contentAudit: item.contentAudit,
        }),
      );
    if (
      unavailableApprovedIds.length ||
      manifest.courses.some(
        (c) => byId.get(c.courseId)?.status !== 'APPROVED_METADATA_ONLY',
      )
    )
      process.exitCode = 1;
  } catch (error) {
    console.error(
      JSON.stringify({
        status: 'FAIL',
        error: error.name,
        code: error.code ?? null,
      }),
    );
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await main();
