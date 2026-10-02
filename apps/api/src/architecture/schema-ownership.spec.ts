import * as sharedTypes from '../common/types/domain.types';
import * as courseSchemas from '../courses/schemas/course.schema';
import * as enrolmentSchemas from '../courses/schemas/enrolment.schema';
import * as legacySchemas from '../schemas';

describe('Canonical schema ownership during compatibility transition', () => {
  it.each([
    ['shared types', sharedTypes] as const,
    ['course schemas', courseSchemas] as const,
    ['enrolment schemas', enrolmentSchemas] as const,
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
