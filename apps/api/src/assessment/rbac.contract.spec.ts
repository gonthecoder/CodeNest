import { ROLES_KEY } from '../common';
import { AssessmentController } from './assessment.controller';
import { LearningController } from '../courses/courses.controller';

describe('Tutor content RBAC contract', () => {
  it.each([
    [LearningController.prototype, 'create'],
    [LearningController.prototype, 'update'],
    [LearningController.prototype, 'publish'],
    [AssessmentController.prototype, 'generate'],
    [AssessmentController.prototype, 'create'],
  ] as const)('allows only tutors on %s.%s', (prototype, method) => {
    const handler = (prototype as unknown as Record<string, unknown>)[method];
    expect(Reflect.getMetadata(ROLES_KEY, handler as object)).toEqual([
      'tutor',
    ]);
  });
});
