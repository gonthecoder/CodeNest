import assert from 'node:assert/strict';
import test from 'node:test';
import { auditCourse } from './audit-rag-catalog.mjs';

const tags = [{ _id: 'tag-1', name: 'Node.js', slug: 'nodejs', active: true }];
const fixture = () => ({
  _id: '0123456789abcdef01234567',
  status: 'published',
  title: 'API course',
  summary: 'Build APIs.',
  description: 'Validation and persistence.',
  difficulty: 'beginner',
  tagIds: ['tag-1'],
  tutorId: 'private-owner',
  reviewNote: 'private moderation',
  modules: [
    {
      title: 'Getting started',
      lessons: [
        {
          title: 'Welcome and learning goals',
          transcript: 'Transcript placeholder for the learning video.',
          storagePath: 'private/video',
          description: 'Private lesson text.',
        },
      ],
    },
  ],
});
const approve = (course) => {
  const audit = auditCourse(course, tags);
  return [
    {
      courseId: audit.metadata.courseId,
      title: audit.metadata.title,
      metadataHash: audit.metadataHash,
    },
  ];
};

test('requires explicit approval and exposes only public metadata', () => {
  const course = fixture();
  assert.equal(auditCourse(course, tags).status, 'REVIEW_REQUIRED');
  const result = auditCourse(course, tags, approve(course));
  assert.equal(result.status, 'APPROVED_METADATA_ONLY');
  assert.equal(result.contentAudit.placeholderTranscriptCount, 1);
  assert(result.contentAudit.introductoryCurriculumOnly);
  const payload = JSON.stringify(result);
  for (const forbidden of [
    'transcript":',
    'storagePath',
    'private/video',
    'private-owner',
    'moderation',
    'Private lesson text',
  ])
    assert(!payload.includes(forbidden));
});

test('excludes unpublished, placeholder metadata and unavailable tags even when approved', () => {
  for (const patch of [
    { status: 'hidden' },
    { summary: 'TODO placeholder' },
    { tagIds: [] },
    { tagIds: ['inactive-tag'] },
    { description: '' },
  ]) {
    const course = { ...fixture(), ...patch };
    assert.equal(
      auditCourse(course, tags, approve(course)).status,
      'EXCLUDED_INVALID_METADATA',
    );
  }
});

test('invalidates approval when public source changes, without indexing private lesson content', () => {
  const course = fixture();
  const approved = approve(course);
  assert.equal(
    auditCourse({ ...course, summary: 'Changed scope.' }, tags, approved)
      .status,
    'REVIEW_REQUIRED_SOURCE_CHANGED',
  );
  course.modules[0].lessons[0].transcript = 'New private transcript.';
  assert.equal(
    auditCourse(course, tags, approved).status,
    'APPROVED_METADATA_ONLY',
  );
  const changedTags = [{ ...tags[0], name: 'Renamed topic' }];
  assert.equal(
    auditCourse(course, changedTags, approved).status,
    'REVIEW_REQUIRED_SOURCE_CHANGED',
  );
});
