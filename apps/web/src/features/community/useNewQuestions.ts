import { useEffect, useState } from 'react';
import { request } from '../../api';
import { useSessionSocket } from '../../socket';

type QuestionCreated = { questionId: string; tagIds: string[] };

export function useNewQuestions(
  filters: string,
  tag: string,
  headCursor?: string | null,
) {
  const socket = useSessionSocket();
  const [notice, setNotice] = useState<{
    filters: string;
    headCursor: string;
  }>();
  const available =
    Boolean(socket) &&
    notice?.filters === filters &&
    notice.headCursor === headCursor;

  useEffect(() => {
    if (!socket || !headCursor || available) return;
    const checkedHead = headCursor;
    const controller = new AbortController();
    const params = new URLSearchParams(filters);
    params.set('since', headCursor);
    let checking = false;
    let checkAgain = false;
    const seen = new Set<string>();

    async function check() {
      if (checking) {
        checkAgain = true;
        return;
      }
      checking = true;
      try {
        const result = await request<{ hasNewQuestions: boolean }>(
          `/questions/feed?${params}`,
          undefined,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted && result.hasNewQuestions) {
          setNotice({ filters, headCursor: checkedHead });
        }
      } catch {
        // A later event or reconnect can retry without disturbing the feed.
      } finally {
        checking = false;
        if (checkAgain && !controller.signal.aborted) {
          checkAgain = false;
          void check();
        }
      }
    }

    function onQuestion(event: QuestionCreated) {
      if (seen.has(event.questionId) || (tag && !event.tagIds.includes(tag)))
        return;
      seen.add(event.questionId);
      if (seen.size > 100) {
        const oldest = seen.values().next().value;
        if (oldest) seen.delete(oldest);
      }
      void check();
    }

    const onReady = () => {
      void check();
    };
    socket.on('session:ready', onReady);
    socket.on('question:created', onQuestion);
    // Cover the gap between loading the head and attaching the listener.
    if (socket.connected) void check();
    return () => {
      controller.abort();
      socket.off('session:ready', onReady);
      socket.off('question:created', onQuestion);
    };
  }, [available, filters, headCursor, socket, tag]);

  return { available, clearNotice: () => setNotice(undefined) };
}
