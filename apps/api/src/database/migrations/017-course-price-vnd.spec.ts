import type { Connection } from 'mongoose';
import { coursePriceVndMigration } from './017-course-price-vnd';

function fixture(...courses: Record<string, unknown>[]) {
  const toArray = jest
    .fn()
    .mockResolvedValueOnce(courses)
    .mockResolvedValue([]);
  const find = jest.fn().mockReturnValue({ toArray });
  const bulkWrite = jest
    .fn()
    .mockResolvedValue({ matchedCount: courses.length });
  const collection = jest.fn().mockReturnValue({ find, bulkWrite });
  return {
    connection: { collection } as unknown as Connection,
    find,
    bulkWrite,
  };
}

it('converts old paid and free course prices without changing legacy fields', async () => {
  const { connection, find, bulkWrite } = fixture(
    { _id: 'paid', priceCents: 2500, currency: 'USD' },
    { _id: 'free', priceCents: 0, currency: 'USD' },
    { _id: 'legacy-default' },
  );
  await coursePriceVndMigration.up(connection);
  await coursePriceVndMigration.up(connection);
  expect(find).toHaveBeenCalledWith(
    { priceVnd: { $exists: false } },
    { projection: { priceCents: 1, currency: 1 } },
  );
  expect(bulkWrite).toHaveBeenCalledTimes(1);
  expect(bulkWrite).toHaveBeenCalledWith([
    {
      updateOne: {
        filter: {
          _id: 'paid',
          priceVnd: { $exists: false },
          priceCents: 2500,
          currency: 'USD',
        },
        update: { $set: { priceVnd: 625_000, currency: 'VND' } },
      },
    },
    {
      updateOne: {
        filter: {
          _id: 'free',
          priceVnd: { $exists: false },
          priceCents: 0,
          currency: 'USD',
        },
        update: { $set: { priceVnd: 0, currency: 'VND' } },
      },
    },
    {
      updateOne: {
        filter: {
          _id: 'legacy-default',
          priceVnd: { $exists: false },
          priceCents: { $exists: false },
          currency: { $exists: false },
        },
        update: { $set: { priceVnd: 0, currency: 'VND' } },
      },
    },
  ]);
});

it.each([
  { priceCents: 10, currency: 'EUR' },
  { priceCents: '100', currency: 'USD' },
  { priceCents: 1.5, currency: 'USD' },
  { priceCents: -1, currency: 'USD' },
])(
  'rejects invalid legacy pricing before writing anything: %j',
  async (invalid) => {
    const { connection, bulkWrite } = fixture(
      { _id: 'valid', priceCents: 2500, currency: 'USD' },
      { _id: 'invalid', ...invalid },
    );
    await expect(coursePriceVndMigration.up(connection)).rejects.toThrow(
      'Cannot convert legacy USD price for course invalid.',
    );
    expect(bulkWrite).not.toHaveBeenCalled();
  },
);
