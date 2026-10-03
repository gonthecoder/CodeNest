import * as notificationTypes from '../notifications/types/notification.types';
import * as notificationSchemas from '../notifications/schemas/notification.schema';
import * as sharedTypes from '../common/types/domain.types';
import * as questionBankSchemas from '../assessment/schemas/question-bank-item.schema';
import * as quizSchemas from '../assessment/schemas/quiz.schema';
import * as quizAttemptSchemas from '../assessment/schemas/quiz-attempt.schema';
import * as questionSchemas from '../community/schemas/question.schema';
import * as answerSchemas from '../community/schemas/answer.schema';
import * as commentSchemas from '../community/schemas/comment.schema';
import * as voteSchemas from '../community/schemas/vote.schema';
import * as reportSchemas from '../community/schemas/report.schema';
import * as userSchemas from '../auth/schemas/user.schema';
import * as refreshSessionSchemas from '../auth/schemas/refresh-session.schema';
import * as courseSchemas from '../courses/schemas/course.schema';
import * as courseProgressSchemas from '../courses/schemas/course-progress.schema';
import * as enrolmentSchemas from '../courses/schemas/enrolment.schema';
import * as lessonProgressSchemas from '../courses/schemas/lesson-progress.schema';
import * as paymentSchemas from '../courses/schemas/payment.schema';
import * as tagSchemas from '../database/schemas/tag.schema';
import * as legacySchemas from '../schemas';
import * as mediaUploadSchemas from '../storage/schemas/media-upload.schema';

describe('Canonical schema ownership during compatibility transition', () => {
  it.each([
    ['shared types', sharedTypes] as const,
    ['notification types', notificationTypes] as const,
    ['notification schema', notificationSchemas] as const,
    ['course schemas', courseSchemas] as const,
    ['enrolment schemas', enrolmentSchemas] as const,
    ['course progress schemas', courseProgressSchemas] as const,
    ['lesson progress schemas', lessonProgressSchemas] as const,
    ['payment schemas', paymentSchemas] as const,
    ['media upload schemas', mediaUploadSchemas] as const,
    ['user schemas', userSchemas] as const,
    ['refresh session schemas', refreshSessionSchemas] as const,
    ['shared tag schema', tagSchemas] as const,
    ['question schema', questionSchemas] as const,
    ['answer schema', answerSchemas] as const,
    ['comment schema', commentSchemas] as const,
    ['vote schema', voteSchemas] as const,
    ['report schema', reportSchemas] as const,
    ['question bank schema', questionBankSchemas] as const,
    ['quiz schema', quizSchemas] as const,
    ['quiz attempt schema', quizAttemptSchemas] as const,
  ])(
    're-exports the same runtime instances from %s',
    (_name, source) => {
      expect(Object.keys(source).length).toBeGreaterThan(0);
      for (const [name, value] of Object.entries(source)) {
        expect((legacySchemas as Record<string, unknown>)[name]).toBe(value);
      }
    },
  );
});
