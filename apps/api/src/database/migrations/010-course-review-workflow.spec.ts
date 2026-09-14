import { courseReviewWorkflowMigration } from './010-course-review-workflow';

describe('Course review workflow migration', () => {
  it('moves unreviewed legacy courses into the moderation queue', async () => {
    const courses = {
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 2 }),
      createIndex: jest.fn().mockResolvedValue('course-review-index'),
    };
    const connection = {
      collection: jest.fn().mockReturnValue(courses),
    };

    await courseReviewWorkflowMigration.up(connection as never);

    expect(courses.updateMany).toHaveBeenCalledWith(
      { status: 'published', reviewedAt: { $exists: false } },
      [
        {
          $set: {
            status: 'pending_review',
            submittedAt: '$$NOW',
            publishedAt: { $ifNull: ['$updatedAt', '$createdAt'] },
            reviewNote: '',
          },
        },
      ],
    );
    expect(courses.createIndex).toHaveBeenCalledWith(
      { status: 1, submittedAt: -1, updatedAt: -1 },
      { name: 'status_1_submittedAt_-1_updatedAt_-1' },
    );
  });
});
