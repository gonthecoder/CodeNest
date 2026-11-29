import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListQuery, QuestionFeedQuery } from './dto/community-query.dto';
import { QuestionDto, VoteDto } from './dto/community.dto';

describe('community DTO validation', () => {
  it('rejects duplicate or malformed tag ids', async () => {
    const dto = plainToInstance(QuestionDto, {
      title: 'A valid question title',
      body: 'A sufficiently detailed question body.',
      tagIds: ['invalid', 'invalid'],
    });
    expect(await validate(dto)).toEqual(
      expect.arrayContaining([expect.objectContaining({ property: 'tagIds' })]),
    );
  });

  it('restricts votes and list sorting to supported values', async () => {
    const vote = plainToInstance(VoteDto, { value: 0 });
    const query = plainToInstance(ListQuery, { sort: 'popular' });
    expect(await validate(vote)).toHaveLength(1);
    expect(await validate(query)).toHaveLength(1);
  });

  it.each(['0', '51', '1.5', 'invalid'])(
    'rejects feed limit %s',
    async (limit) => {
      const dto = plainToInstance(QuestionFeedQuery, { limit });
      expect(await validate(dto)).toEqual([
        expect.objectContaining({ property: 'limit' }),
      ]);
    },
  );
});
