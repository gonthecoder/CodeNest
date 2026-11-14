import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  useLocation,
  useNavigationType,
  useSearchParams,
} from 'react-router-dom';
import { request } from '../api';
import type { Tag } from '../types/models';

export function useSearchFilters() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigation = useNavigationType();
  const q = (params.get('q') || '').trim().slice(0, 160);
  const [draft, setDraft] = useState({ q, key: location.key, value: q });
  const moved = draft.key !== location.key;
  const resetDraft = draft.q !== q || (moved && navigation === 'POP');
  const search = resetDraft ? q : draft.value;
  if (resetDraft || moved) setDraft({ q, key: location.key, value: search });
  const keyword = search.trim();
  const { data: tags = [] } = useQuery({
    queryKey: ['tags'],
    queryFn: () => request<Tag[]>('/tags'),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (keyword === q) return;
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(params);
      if (keyword) next.set('q', keyword);
      else next.delete('q');
      next.delete('page');
      setParams(next);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [keyword, params, q, setParams]);

  function setFilter(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (name !== 'page') next.delete('page');
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next);
  }

  return {
    params,
    tags,
    q,
    search,
    setSearch: (value: string) => setDraft({ q, key: location.key, value }),
    setFilter,
    clearFilters: () => {
      setDraft({ q, key: location.key, value: '' });
      setParams({});
    },
  };
}
