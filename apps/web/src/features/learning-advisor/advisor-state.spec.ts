import { describe, expect, it } from 'vitest';
import { advisorErrorMessage, conversationMessages } from './advisor-state';
import type { AssistantMessage, MessagePage } from './types';

const message = (id: string): AssistantMessage => ({
  id,
  role: 'user',
  content: id,
  createdAt: '2026-01-01T00:00:00.000Z',
  reply: null,
});
const page = (conversationId: string, ids: string[]): MessagePage => ({
  revision: 1,
  conversationId,
  items: ids.map(message),
  nextCursor: null,
});

describe('conversationMessages', () => {
  it('orders pages oldest first, drops duplicates and other conversations', () => {
    const pages = [
      page('c1', ['m3', 'm4']),
      page('old', ['x1']),
      page('c1', ['m1', 'm2', 'm3']),
    ];
    expect(conversationMessages(pages, 'c1').map((m) => m.id)).toEqual([
      'm1',
      'm2',
      'm3',
      'm4',
    ]);
  });

  it('returns nothing before the history loads', () => {
    expect(conversationMessages(undefined, 'c1')).toEqual([]);
  });
});

describe('advisorErrorMessage', () => {
  it.each([
    [null, ''],
    [{ status: 409 }, 'Your learning state changed'],
    [{ code: 'REQUEST_TIMEOUT' }, 'The reply could not be confirmed'],
    [{ code: 'NETWORK_ERROR' }, 'The reply could not be confirmed'],
    [{ status: 429 }, 'Too many requests'],
  ])('maps %j', (error, expected) => {
    const result = advisorErrorMessage(error);
    if (expected) expect(result).toContain(expected);
    else expect(result).toBe('');
  });

  it('falls back to the error text for anything else', () => {
    expect(advisorErrorMessage(new Error('Server is down'))).toBe(
      'Server is down',
    );
  });
});
