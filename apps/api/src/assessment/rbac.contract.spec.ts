import { ROLES_KEY } from '../common';
import { LearningController } from '../courses/controllers/learning.controller';
import { AssessmentController } from './controllers/assessment.controller';

describe('Tutor content RBAC contract', () => {
  it.each([
    [LearningController.prototype, 'create'],
    [LearningController.prototype, 'update'],
    [LearningController.prototype, 'publish'],
    [AssessmentController.prototype, 'createQuestion'],
    [AssessmentController.prototype, 'create'],
    [AssessmentController.prototype, 'tutorQuizzes'],
    [AssessmentController.prototype, 'archiveQuiz'],
  ] as const)('allows only tutors on %s.%s', (prototype, method) => {
    const handler = (prototype as unknown as Record<string, unknown>)[method];
    expect(Reflect.getMetadata(ROLES_KEY, handler as object)).toEqual([
      'tutor',
    ]);
  });
});
