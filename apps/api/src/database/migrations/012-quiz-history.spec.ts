import { quizHistoryMigration } from './012-quiz-history';

it('adds only the compound personal history index using the migration mechanism', async () => {
  const createIndex = jest
    .fn()
    .mockResolvedValue('studentId_1_createdAt_-1__id_-1');
  const connection = { collection: jest.fn().mockReturnValue({ createIndex }) };
  await quizHistoryMigration.up(connection as never);
  expect(connection.collection).toHaveBeenCalledWith('quizattempts');
  expect(createIndex).toHaveBeenCalledWith(
    { studentId: 1, createdAt: -1, _id: -1 },
    { name: 'studentId_1_createdAt_-1__id_-1' },
  );
});
