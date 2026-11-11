import { useCallback, useEffect, useRef } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { request, type ApiError, type RequestOptions } from '../../api';
import { useAuth } from '../../auth';
import type {
  AssistantState,
  MessagePage,
  RoadmapRecommendations,
} from './types';

function useAdvisorRequest() {
  const { user, token, refresh } = useAuth();
  const ownerId = user?.id;
  const lifetime = useRef({ ownerId, active: true });
  if (lifetime.current.ownerId !== ownerId)
    lifetime.current = { ownerId, active: true };
  const scope = lifetime.current;
  useEffect(() => {
    scope.active = true;
    return () => {
      scope.active = false;
    };
  }, [scope]);
  return useCallback(
    async <T>(path: string, options: RequestOptions = {}): Promise<T> => {
      const current = () => scope.active && lifetime.current === scope;
      const changed = () =>
        Object.assign(
          new Error(
            'Your session changed. Review your learning state before trying again.',
          ),
          { code: 'SESSION_CHANGED' },
        );
      if (!current()) throw changed();
      try {
        const result = await request<T>(path, token, options);
        if (!current()) throw changed();
        return result;
      } catch (error) {
        // A late 401 must never replay private input under a different session.
        if (!current()) throw changed();
        if ((error as ApiError).status !== 401 || options.signal?.aborted)
          throw error;
        const renewed = await refresh();
        if (!current()) throw changed();
        if (!renewed) throw error;
        return request<T>(path, renewed, options);
      }
    },
    [token, refresh, scope],
  );
}

export function useLearningRoadmap(polling = false) {
  const { user, token } = useAuth();
  const fetch = useAdvisorRequest();
  return useQuery({
    queryKey: ['learning-roadmap', user?.id],
    queryFn: ({ signal }) =>
      fetch<AssistantState>('/me/learning-roadmap', { signal }),
    enabled: Boolean(user && token),
    retry: false,
    refetchInterval: (query) =>
      polling || query.state.data?.processing ? 2000 : false,
  });
}

export function useRoadmapRecommendations() {
  const fetch = useAdvisorRequest();
  return useMutation({
    retry: false,
    mutationFn: () =>
      fetch<RoadmapRecommendations>('/me/learning-roadmap/recommendations', {
        method: 'POST',
        timeoutMs: 20_000,
      }),
  });
}

export function useLearningMessages(
  conversationId: string | null | undefined,
  revision?: number,
) {
  const { user, token } = useAuth();
  const ownerId = user?.id;
  const client = useQueryClient();
  const fetch = useAdvisorRequest();
  const previous = useRef({ ownerId, conversationId, revision });
  useEffect(() => {
    const old = previous.current;
    previous.current = { ownerId, conversationId, revision };
    if (
      conversationId &&
      old.ownerId === ownerId &&
      old.conversationId === conversationId &&
      old.revision !== revision
    )
      void client.invalidateQueries({
        queryKey: ['learning-chat', ownerId, conversationId],
      });
  }, [client, ownerId, conversationId, revision]);
  return useInfiniteQuery({
    queryKey: ['learning-chat', user?.id, conversationId],
    queryFn: ({ signal, pageParam }) =>
      fetch<MessagePage>(
        '/me/learning-chat/messages?limit=20' +
          (pageParam ? `&before=${encodeURIComponent(pageParam)}` : ''),
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: Boolean(user && token && conversationId),
    retry: false,
  });
}

export type AssistantAction =
  | { type: 'message'; content: string }
  | { type: 'propose' }
  | { type: 'clear' }
  | { type: 'confirmGoal' | 'discardGoal' | 'accept' | 'discard'; id: string };

function endpoint(action: AssistantAction) {
  switch (action.type) {
    case 'message':
      return ['/me/learning-chat/messages', 'POST'];
    case 'propose':
      return ['/me/learning-roadmap/proposals', 'POST'];
    case 'clear':
      return ['/me/learning-chat', 'DELETE'];
    case 'confirmGoal':
      return [`/me/learning-chat/goals/${action.id}/confirm`, 'POST'];
    case 'discardGoal':
      return [`/me/learning-chat/goals/${action.id}`, 'DELETE'];
    case 'accept':
      return [`/me/learning-roadmap/proposals/${action.id}/accept`, 'POST'];
    case 'discard':
      return [`/me/learning-roadmap/proposals/${action.id}`, 'DELETE'];
  }
}

export function useAssistantActions() {
  const { user } = useAuth();
  const client = useQueryClient();
  const fetch = useAdvisorRequest();
  const stateKey = ['learning-roadmap', user?.id];
  return useMutation({
    retry: false,
    mutationFn: async (action: AssistantAction) => {
      let state = client.getQueryData<AssistantState>(stateKey);
      if (action.type === 'clear')
        state = await fetch<AssistantState>('/me/learning-chat');
      if (!state)
        throw new Error('Refresh your learning advisor before trying again.');
      const [path, method] = endpoint(action);
      return fetch<AssistantState>(path, {
        method,
        timeoutMs: 240_000,
        body: JSON.stringify({
          expectedRevision: state.revision,
          ...(action.type === 'message' ? { content: action.content } : {}),
        }),
      });
    },
    onSettled: async (_data, _error, action) => {
      // Read authoritative state again; a late mutation response must not restore cleared data.
      if (action.type === 'clear') {
        await client.cancelQueries({ queryKey: ['learning-chat', user?.id] });
        client.removeQueries({ queryKey: ['learning-chat', user?.id] });
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: stateKey }),
        client.invalidateQueries({ queryKey: ['learning-chat', user?.id] }),
      ]);
    },
  });
}
