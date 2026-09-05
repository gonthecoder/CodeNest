import type { Connection } from 'mongoose';

export const baselineMigration = {
  version: '001-baseline',
  description:
    'Backfill safe defaults and synchronize declared MongoDB indexes.',
  async up(connection: Connection) {
    await Promise.all([
      connection.collection('users').updateMany(
        { role: { $exists: false } },
        {
          $set: {
            role: 'student',
            requestedRole: 'student',
            tutorApproval: 'none',
            skillLevel: 'beginner',
          },
        },
      ),
      connection
        .collection('questions')
        .updateMany(
          { status: { $exists: false } },
          { $set: { status: 'visible' } },
        ),
      connection
        .collection('answers')
        .updateMany(
          { status: { $exists: false } },
          { $set: { status: 'visible' } },
        ),
      connection
        .collection('comments')
        .updateMany(
          { status: { $exists: false } },
          { $set: { status: 'visible' } },
        ),
      connection
        .collection('courses')
        .updateMany(
          { currency: { $exists: false } },
          { $set: { currency: 'USD' } },
        ),
      connection
        .collection('courses')
        .updateMany(
          { status: { $exists: false } },
          { $set: { status: 'draft' } },
        ),
      connection
        .collection('questionbankitems')
        .updateMany(
          { source: { $exists: false } },
          { $set: { source: 'seed' } },
        ),
    ]);

    for (const collectionName of ['questions', 'courses']) {
      const collection = connection.collection(collectionName);
      const indexes = await collection.indexes();
      for (const index of indexes) {
        if (index.name && index.weights) await collection.dropIndex(index.name);
      }
    }

    await Promise.all(
      Object.values(connection.models).map((model) => model.syncIndexes()),
    );
  },
} as const;
