import { auditCourse } from './utils/catalog';
import * as approval from './catalog-approval.json';
import { CourseCatalogService } from './services/course-catalog.service';

it('loads only the explicitly reviewed IDs and a public projection without lesson bodies or transcript', async () => {
  const courses = {
    find: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({ lean: async () => [] }),
    }),
  };
  const tags = {
    find: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({ lean: async () => [] }),
    }),
  };
  const service = new CourseCatalogService(courses as never, tags as never);
  expect(await service.approvedSources()).toEqual([]);
  expect(courses.find).toHaveBeenCalledWith({
    status: 'published',
    _id: { $in: approval.courses.map((s) => s.courseId) },
  });
  const projection = courses.find.mock.results[0].value.select.mock
    .calls[0][0] as string;
  expect(projection).toBe(
    'title summary description difficulty status tagIds modules.title modules.lessons.title',
  );
  expect(projection).not.toMatch(/transcript|storagePath|tutorId|reviewNote/);
});

it('invalidates approval when an active tag or public title changes, even if an old vector still exists', () => {
  const course = {
    _id: '1'.repeat(24),
    title: 'JavaScript',
    summary: 'Summary',
    description: 'Description',
    difficulty: 'beginner',
    status: 'published',
    tagIds: ['tag'],
  };
  const tag = {
    _id: 'tag',
    name: 'JavaScript',
    slug: 'javascript',
    active: true,
  };
  const { metadataHash } = auditCourse(course, [tag]);
  const allow = [{ courseId: course._id, title: course.title, metadataHash }];
  expect(auditCourse(course, [tag], allow).status).toBe(
    'APPROVED_METADATA_ONLY',
  );
  expect(auditCourse({ ...course, title: 'Python' }, [tag], allow).status).toBe(
    'REVIEW_REQUIRED_SOURCE_CHANGED',
  );
  expect(auditCourse(course, [{ ...tag, active: false }], allow).status).toBe(
    'EXCLUDED_INVALID_METADATA',
  );
});
