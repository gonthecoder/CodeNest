import { createHash } from 'node:crypto';

export type CatalogApproval = {
  courseId: string;
  title: string;
  metadataHash: string;
};
export type CatalogTag = {
  _id: unknown;
  name?: unknown;
  slug?: unknown;
  active?: boolean;
};
export type CatalogInput = {
  _id: unknown;
  title?: unknown;
  summary?: unknown;
  description?: unknown;
  difficulty?: unknown;
  status?: unknown;
  tagIds?: unknown[];
  modules?: {
    title?: unknown;
    lessons?: { title?: unknown; transcript?: unknown }[];
  }[];
};

const text = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';
const placeholder = (value: string) =>
  /\bplaceholder\b|add (?:an? |the )?(?:accessible )?(?:lesson )?transcript|tutor lesson description|\blorem ipsum\b|\btodo\b/i.test(
    value,
  );

export function auditCourse(
  course: CatalogInput,
  tags: CatalogTag[],
  approved: CatalogApproval[] = [],
) {
  const tagById = new Map(tags.map((tag) => [String(tag._id), tag]));
  const tagIds = Array.isArray(course.tagIds) ? course.tagIds.map(String) : [];
  const modules = Array.isArray(course.modules) ? course.modules : [];
  const lessons = modules.flatMap((module) =>
    Array.isArray(module.lessons) ? module.lessons : [],
  );
  const metadata = {
    courseId: String(course._id),
    title: text(course.title),
    summary: text(course.summary),
    description: text(course.description),
    difficulty: text(course.difficulty),
    tags: [...new Set(tagIds)].sort().flatMap((id) => {
      const tag = tagById.get(id);
      return tag?.active === true
        ? [{ id, name: text(tag.name), slug: text(tag.slug) }]
        : [];
    }),
    syllabus: modules.map((module) => ({
      title: text(module.title),
      lessons: (Array.isArray(module.lessons) ? module.lessons : []).map(
        (lesson) => ({ title: text(lesson.title) }),
      ),
    })),
  };
  const issues: string[] = [];
  if (course.status !== 'published') issues.push('NOT_PUBLISHED');
  if (![metadata.title, metadata.summary, metadata.description].every(Boolean))
    issues.push('MISSING_PUBLIC_DESCRIPTION');
  if (!['beginner', 'intermediate', 'advanced'].includes(metadata.difficulty))
    issues.push('INVALID_DIFFICULTY');
  if (!tagIds.length || metadata.tags.length !== new Set(tagIds).size)
    issues.push('MISSING_OR_INACTIVE_TAGS');
  const publicTexts = [
    metadata.title,
    metadata.summary,
    metadata.description,
    ...metadata.syllabus.flatMap((module) => [
      module.title,
      ...module.lessons.map((lesson) => lesson.title),
    ]),
  ];
  if (publicTexts.some(placeholder)) issues.push('PLACEHOLDER_PUBLIC_METADATA');
  const metadataHash = createHash('sha256')
    .update(JSON.stringify(metadata))
    .digest('hex');
  const approval = approved.find((item) => item.courseId === metadata.courseId);
  const status = issues.length
    ? 'EXCLUDED_INVALID_METADATA'
    : !approval
      ? 'REVIEW_REQUIRED'
      : approval.metadataHash !== metadataHash ||
          approval.title !== metadata.title
        ? 'REVIEW_REQUIRED_SOURCE_CHANGED'
        : 'APPROVED_METADATA_ONLY';
  return {
    metadata,
    metadataHash,
    status,
    issues,
    contentAudit: {
      lessonCount: lessons.length,
      missingTranscriptCount: lessons.filter(
        (lesson) => !text(lesson.transcript),
      ).length,
      placeholderTranscriptCount: lessons.filter((lesson) =>
        placeholder(text(lesson.transcript)),
      ).length,
      introductoryCurriculumOnly:
        lessons.length > 0 &&
        lessons.every((lesson) =>
          /welcome|introduction|introductory|learning goals/i.test(
            text(lesson.title),
          ),
        ),
    },
    limitations: [
      'PUBLIC_METADATA_ONLY',
      'PREREQUISITES_NOT_VERIFIED',
      'FULL_LEARNING_COVERAGE_NOT_VERIFIED',
    ],
  };
}

export type ApprovedSource = ReturnType<typeof auditCourse>;

export function sourceText(source: ApprovedSource) {
  const m = source.metadata;
  // shortcut: bounded course metadata only; add lesson chunks after real curricula are reviewed.
  return [
    `Course: ${m.title}`,
    `Tags: ${m.tags.map((tag) => tag.name).join(', ')}`,
    `Level: ${m.difficulty}`,
    m.summary,
    m.description.slice(0, 1200),
    `Outline: ${m.syllabus
      .flatMap((module) => [
        module.title,
        ...module.lessons.map((lesson) => lesson.title),
      ])
      .join('; ')
      .slice(0, 400)}`,
  ]
    .join('\n')
    .slice(0, 2400);
}
