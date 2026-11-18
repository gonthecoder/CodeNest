import { describe, expect, it } from 'vitest';
import { feedFilters } from './question-feed';

const parse = (query: string, q = '') =>
  feedFilters(new URLSearchParams(query), q);

describe('feedFilters', () => {
  it('defaults to the newest first page', () => {
    expect(parse('')).toEqual({
      tag: '',
      sort: 'newest',
      page: 1,
      filterKey: 'sort=newest',
    });
  });

  it('keeps a valid sort, tag, page and search in a stable key', () => {
    expect(parse('tag=react&sort=votes&page=3', 'hooks')).toEqual({
      tag: 'react',
      sort: 'votes',
      page: 3,
      filterKey: 'q=hooks&tag=react&sort=votes',
    });
  });

  it.each(['0', '-2', '1.5', '1001', 'abc'])(
    'falls back to page 1 for page=%s',
    (page) => expect(parse(`page=${page}`).page).toBe(1),
  );

  it('falls back to newest for an unknown sort', () => {
    expect(parse('sort=random').sort).toBe('newest');
  });
});
