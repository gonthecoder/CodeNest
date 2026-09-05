import { type Connection, Types } from 'mongoose';

export const openReportUniquenessMigration = {
  version: '008-open-report-uniqueness',
  description:
    'Deduplicate open reports and enforce one open report per member and target.',
  async up(connection: Connection) {
    const reports = connection.collection('reports');
    const duplicates = await reports
      .aggregate<{ ids: Types.ObjectId[] }>([
        { $match: { status: 'open' } },
        {
          $group: {
            _id: {
              reporterId: '$reporterId',
              targetType: '$targetType',
              targetId: '$targetId',
            },
            ids: { $push: '$_id' },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
      ])
      .toArray();
    for (const duplicate of duplicates)
      await reports.deleteMany({ _id: { $in: duplicate.ids.slice(1) } });

    await reports.createIndex(
      { reporterId: 1, targetType: 1, targetId: 1 },
      {
        name: 'reporterId_1_targetType_1_targetId_1_open',
        unique: true,
        partialFilterExpression: { status: 'open' },
      },
    );
  },
} as const;
