import type { Connection } from 'mongoose';

export const objectIdReferencesMigration = {
  version: '002-object-id-references',
  description:
    'Normalize legacy string references used by enrolment, payment and progress access checks.',
  async up(connection: Connection) {
    const fields: Record<string, string[]> = {
      enrolments: ['userId', 'courseId'],
      lessonprogresses: ['userId', 'courseId', 'lessonId'],
      payments: ['userId', 'courseId'],
    };
    for (const [collectionName, names] of Object.entries(fields)) {
      const collection = connection.collection(collectionName);
      for (const name of names) {
        await collection.updateMany({ [name]: { $type: 'string' } }, [
          { $set: { [name]: { $toObjectId: `$${name}` } } },
        ]);
      }
    }
  },
} as const;
