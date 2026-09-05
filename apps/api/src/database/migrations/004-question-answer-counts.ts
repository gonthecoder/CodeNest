import { Types, type Connection } from 'mongoose';

export const questionAnswerCountsMigration = {
  version: '004-question-answer-counts',
  description:
    'Rebuild denormalized visible answer counts used by community filtering and cards.',
  async up(connection: Connection) {
    const questions = connection.collection('questions');
    const answers = connection.collection('answers');
    await questions.updateMany({}, { $set: { answerCount: 0 } });
    const counts = await answers
      .aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { status: 'visible' } },
        { $group: { _id: '$questionId', count: { $sum: 1 } } },
      ])
      .toArray();
    if (counts.length)
      await questions.bulkWrite(
        counts.map((item) => ({
          updateOne: {
            filter: { _id: item._id },
            update: { $set: { answerCount: item.count } },
          },
        })),
      );
  },
} as const;
