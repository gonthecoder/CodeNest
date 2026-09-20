import { Types } from 'mongoose';
import { LearningService } from './courses.service';

describe('LearningService free enrolment notifications', () => {
  const courseId = new Types.ObjectId();
  const tutorId = new Types.ObjectId();
  const studentId = new Types.ObjectId();
  const courses = {
    findOne: jest.fn(),
  };
  const enrolments = {
    updateOne: jest.fn(),
  };
  const notifications = {
    createNotification: jest.fn(),
  };
  const service = new LearningService(
    courses as never,
    {} as never,
    enrolments as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    notifications as never,
    {} as never,
  );
  const student = {
    id: studentId.toString(),
    role: 'student' as const,
    email: 'student@example.test',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    courses.findOne.mockResolvedValue({
      _id: courseId,
      tutorId,
      priceCents: 0,
    });
    enrolments.updateOne.mockResolvedValue({ upsertedCount: 1 });
    notifications.createNotification.mockResolvedValue(undefined);
  });

  it('notifies the course tutor when a new free enrolment is created', async () => {
    await service.enrolFree(courseId.toString(), student);

    expect(notifications.createNotification).toHaveBeenCalledWith({
      recipientId: tutorId.toString(),
      actorId: studentId.toString(),
      type: 'COURSE_ENROLLED',
      title: 'A student enrolled in your course',
      entityType: 'course',
      entityId: courseId.toString(),
      metadata: { source: 'free' },
      dedupeKey: `course-enrolled:${courseId.toString()}:${studentId.toString()}`,
    });
  });

  it('does not notify the tutor when the enrolment already exists', async () => {
    enrolments.updateOne.mockResolvedValue({ upsertedCount: 0 });

    await service.enrolFree(courseId.toString(), student);

    expect(notifications.createNotification).not.toHaveBeenCalled();
  });
});
