import type { Connection } from 'mongoose';

export const coursePriceVndMigration = {
  version: '017-course-price-vnd',
  description: 'Convert legacy USD cent prices to VND at 250 VND per cent.',
  async up(connection: Connection) {
    const courses = connection.collection('courses');
    const missingVndPrice = { priceVnd: { $exists: false } };
    const legacy = await courses
      .find(missingVndPrice, { projection: { priceCents: 1, currency: 1 } })
      .toArray();
    const updates = legacy.map((course) => {
      const { _id, priceCents = 0, currency = 'USD' } = course;
      if (
        currency !== 'USD' ||
        typeof priceCents !== 'number' ||
        !Number.isInteger(priceCents) ||
        priceCents < 0 ||
        priceCents > 1_000_000
      ) {
        throw new Error(
          `Cannot convert legacy USD price for course ${String(_id)}.`,
        );
      }
      return {
        updateOne: {
          filter: {
            _id,
            ...missingVndPrice,
            priceCents: course.priceCents ?? { $exists: false },
            currency: course.currency ?? { $exists: false },
          },
          update: { $set: { priceVnd: priceCents * 250, currency: 'VND' } },
        },
      };
    });
    if (!updates.length) return;
    const result = await courses.bulkWrite(updates);
    if (result.matchedCount !== updates.length) {
      throw new Error(
        'Course prices changed during migration. Run the migration again.',
      );
    }
  },
} as const;
