import { Connection } from 'mongoose';
import { learningAssistantMigration } from './016-learning-assistant';
import { LearningRoadmapSchema } from '../../learning-roadmap/schemas/learning-roadmap.schema';
import { LearningMessageSchema } from '../../learning-roadmap/schemas/learning-message.schema';

it('creates canonical owner/history indexes idempotently without expiring conversation history', async () => {
  const createIndex = jest.fn();
  const collection = jest.fn().mockReturnValue({ createIndex });
  const connection = { collection } as unknown as Connection;
  await learningAssistantMigration.up(connection);
  await learningAssistantMigration.up(connection);
  expect(collection.mock.calls.map(([name]) => name)).toEqual([
    'learningroadmaps',
    'learningmessages',
    'learningroadmaps',
    'learningmessages',
  ]);
  expect(createIndex.mock.calls.slice(0, 2)).toEqual([
    [{ userId: 1 }, { unique: true }],
    [{ userId: 1, conversationId: 1, _id: -1 }],
  ]);
  expect(LearningRoadmapSchema.indexes()[0][0]).toEqual({ userId: 1 });
  expect(LearningMessageSchema.indexes()[0][0]).toEqual({
    userId: 1,
    conversationId: 1,
    _id: -1,
  });
  expect(
    LearningMessageSchema.indexes().some(
      ([, options]) => 'expireAfterSeconds' in options,
    ),
  ).toBe(false);
});
