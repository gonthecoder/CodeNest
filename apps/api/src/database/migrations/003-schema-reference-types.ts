import type { Connection } from 'mongoose';

export const schemaReferenceTypesMigration = {
  version: '003-schema-reference-types',
  description:
    'Normalize all legacy string reference fields after declaring Mongoose ObjectId paths explicitly.',
  async up(connection: Connection) {
    const scalarFields: Record<string, string[]> = {
      refreshsessions: ['userId'],
      questions: ['authorId', 'acceptedAnswerId'],
      answers: ['questionId', 'authorId'],
      comments: ['parentId', 'authorId'],
      votes: ['userId', 'targetId'],
      reports: ['reporterId', 'targetId'],
      courses: ['tutorId'],
      enrolments: ['userId', 'courseId'],
      payments: ['userId', 'courseId'],
      lessonprogresses: ['userId', 'courseId', 'lessonId'],
      questionbankitems: ['tutorId', 'courseId', 'tagId'],
      quizzes: ['tutorId', 'courseId'],
      quizattempts: ['studentId', 'quizId'],
    };
    const arrayFields: Record<string, string[]> = {
      users: ['followedTags'],
      questions: ['tagIds'],
      courses: ['tagIds'],
      quizzes: ['tagIds', 'questionIds'],
    };

    for (const [collectionName, names] of Object.entries(scalarFields)) {
      const collection = connection.collection(collectionName);
      for (const name of names) {
        await collection.updateMany({ [name]: { $type: 'string' } }, [
          {
            $set: {
              [name]: {
                $convert: {
                  input: `$${name}`,
                  to: 'objectId',
                  onError: `$${name}`,
                  onNull: `$${name}`,
                },
              },
            },
          },
        ]);
      }
    }
    for (const [collectionName, names] of Object.entries(arrayFields)) {
      const collection = connection.collection(collectionName);
      for (const name of names) {
        await collection.updateMany({ [name]: { $type: 'array' } }, [
          {
            $set: {
              [name]: {
                $map: {
                  input: `$${name}`,
                  as: 'reference',
                  in: {
                    $convert: {
                      input: '$$reference',
                      to: 'objectId',
                      onError: '$$reference',
                      onNull: '$$reference',
                    },
                  },
                },
              },
            },
          },
        ]);
      }
    }
    await connection
      .collection('quizattempts')
      .updateMany({ answers: { $type: 'array' } }, [
        {
          $set: {
            answers: {
              $map: {
                input: '$answers',
                as: 'answer',
                in: {
                  $mergeObjects: [
                    '$$answer',
                    {
                      questionId: {
                        $convert: {
                          input: '$$answer.questionId',
                          to: 'objectId',
                          onError: '$$answer.questionId',
                          onNull: '$$answer.questionId',
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      ]);
  },
} as const;
