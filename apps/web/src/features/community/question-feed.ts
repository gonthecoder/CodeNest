import { useLayoutEffect, useRef } from 'react';
import type { NavigationType } from 'react-router-dom';
import type { Question } from '../../types/models';

export type QuestionFeedPage = {
  items: Question[];
  hasNextPage: boolean;
  nextCursor: string | null;
  headCursor: string | null;
};

export type FeedSort = 'newest' | 'votes' | 'unanswered';

/** Reads the feed filters from the URL; an invalid sort or page falls back to the default. */
export function feedFilters(params: URLSearchParams, q: string) {
  const tag = params.get('tag') || '';
  const order = params.get('sort');
  const sort: FeedSort =
    order === 'votes' || order === 'unanswered' ? order : 'newest';
  const requestedPage = Number(params.get('page'));
  const page =
    Number.isInteger(requestedPage) &&
    requestedPage >= 1 &&
    requestedPage <= 1000
      ? requestedPage
      : 1;
  const filterKey = new URLSearchParams({
    ...(q ? { q } : {}),
    ...(tag ? { tag } : {}),
    sort,
  }).toString();
  return { tag, sort, page, filterKey };
}

// Scroll position per history entry, kept for the 30 most recent entries.
const feedScroll = new Map<string, number>();

/**
 * Restores the feed's scroll position when returning with Back/Forward (POP),
 * and starts at the top for a new navigation.
 */
export function useFeedScrollRestoration(
  loaded: boolean,
  locationKey: string,
  navigation: NavigationType,
) {
  const restored = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!loaded || restored.current === locationKey) return;
    restored.current = locationKey;
    window.scrollTo(
      0,
      navigation === 'POP' ? feedScroll.get(locationKey) || 0 : 0,
    );
  }, [loaded, locationKey, navigation]);

  useLayoutEffect(() => {
    return () => {
      feedScroll.set(locationKey, window.scrollY);
      if (feedScroll.size > 30) {
        const oldest = feedScroll.keys().next().value;
        if (oldest) feedScroll.delete(oldest);
      }
    };
  }, [locationKey]);
}
