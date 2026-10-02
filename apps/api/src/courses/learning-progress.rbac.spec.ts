import { ROLES_KEY } from '../common';
import { LearningProgressController } from './controllers/learning-progress.controller';
import { MyLearningProgressController } from './controllers/my-learning-progress.controller';

describe('Learning progress RBAC contract', () => {
  it.each([LearningProgressController, MyLearningProgressController])(
    'allows learners with any account role on %s',
    (controller) => {
      expect(Reflect.getMetadata(ROLES_KEY, controller)).toEqual([
        'student',
        'tutor',
        'admin',
      ]);
    },
  );
});
