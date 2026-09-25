import { ROLES_KEY } from '../common';
import {
  LearningProgressController,
  MyLearningProgressController,
} from './courses.controller';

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
