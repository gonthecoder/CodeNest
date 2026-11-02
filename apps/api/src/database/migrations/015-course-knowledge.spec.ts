import { Connection } from 'mongoose';
import { CourseKnowledgeSchema } from '../../learning-roadmap/schemas/course-knowledge.schema';
import { courseKnowledgeMigration } from './015-course-knowledge';

it('creates the canonical idempotent unique index only on derived course knowledge', async () => {
  const createIndex = jest.fn();
  const collection = jest.fn(() => ({ createIndex }));
  const connection = { collection } as unknown as Connection;
  await courseKnowledgeMigration.up(connection);
  await courseKnowledgeMigration.up(connection);
  expect(collection.mock.calls).toEqual([
    ['courseknowledges'],
    ['courseknowledges'],
  ]);
  expect(createIndex.mock.calls).toEqual([
    [{ courseId: 1 }, { unique: true }],
    [{ courseId: 1 }, { unique: true }],
  ]);
  expect(CourseKnowledgeSchema.indexes()[0]).toEqual([
    { courseId: 1 },
    { unique: true, background: true },
  ]);
});
