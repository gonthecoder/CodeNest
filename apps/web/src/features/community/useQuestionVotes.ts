import {
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { request } from '../../api';
import { useAuth } from '../../auth';
import type { QuestionDetail } from '../../types/models';
import { errorText } from '../../utils/format';
import type { QuestionFeedPage } from './question-feed';

function updateVoteScore(
  detail: QuestionDetail | undefined,
  targetId: string,
  score: number,
): QuestionDetail | undefined {
  if (!detail) return detail;
  return {
    ...detail,
    question:
      detail.question._id === targetId
        ? { ...detail.question, voteScore: score }
        : detail.question,
    answers: detail.answers.map((answer) =>
      answer._id === targetId ? { ...answer, voteScore: score } : answer,
    ),
  };
}

/**
 * The learner's own votes on a question page, and the vote mutation.
 * A vote updates the score at once and rolls back if the server rejects it.
 */
export function useQuestionVotes(
  id: string,
  setError: (message: string) => void,
) {
  const { token, user } = useAuth();
  const queryClient = useQueryClient();
  const votesQueryKey = ['question-votes', id, user?.id];
  const {
    data: activeVotes = {},
    isPending: votesLoading,
    error: votesError,
  } = useQuery({
    queryKey: votesQueryKey,
    queryFn: ({ signal }) =>
      request<Record<string, number>>(`/questions/${id}/my-votes`, token, {
        signal,
      }),
    enabled: Boolean(user && token),
  });
  const votesUnavailable = Boolean(
    user && token && (votesLoading || votesError),
  );
  const vote = useMutation({
    mutationFn: ({
      targetType,
      targetId,
      value,
    }: {
      targetType: 'questions' | 'answers';
      targetId: string;
      value: 1 | -1;
    }) =>
      request<{ activeVote: number; voteScore: number }>(
        `/${targetType}/${targetId}/vote`,
        token,
        { method: 'POST', body: JSON.stringify({ value }) },
      ),
    onMutate: async ({ targetId, value }) => {
      setError('');
      if (!user || !token) return;
      // Prevent an in-flight detail fetch from replacing the optimistic score.
      await queryClient.cancelQueries({ queryKey: ['question', id] });
      await queryClient.cancelQueries({ queryKey: votesQueryKey });
      const previous = queryClient.getQueryData<QuestionDetail>([
        'question',
        id,
      ]);
      const target =
        previous?.question._id === targetId
          ? previous.question
          : previous?.answers.find((item) => item._id === targetId);
      if (!target) return;
      const previousActiveVote =
        queryClient.getQueryData<Record<string, number>>(votesQueryKey)?.[
          targetId
        ] ?? 0;
      const nextActiveVote = previousActiveVote === value ? 0 : value;
      queryClient.setQueryData<QuestionDetail>(['question', id], (current) =>
        updateVoteScore(
          current,
          targetId,
          target.voteScore + nextActiveVote - previousActiveVote,
        ),
      );
      queryClient.setQueryData<Record<string, number>>(
        votesQueryKey,
        (current) => ({
          ...current,
          [targetId]: nextActiveVote,
        }),
      );
      return {
        previousScore: target.voteScore,
        previousActiveVote,
        votesQueryKey,
        questionId: id,
      };
    },
    onSuccess: (result, variables, context) => {
      queryClient.setQueryData<QuestionDetail>(
        ['question', context?.questionId ?? id],
        (current) =>
          updateVoteScore(current, variables.targetId, result.voteScore),
      );
      if (context)
        queryClient.setQueryData<Record<string, number>>(
          context.votesQueryKey,
          (current) => ({
            ...current,
            [variables.targetId]: result.activeVote,
          }),
        );
      if (variables.targetType === 'questions') {
        queryClient.setQueriesData<InfiniteData<QuestionFeedPage>>(
          { queryKey: ['questions', 'feed'] },
          (current) =>
            current && {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                items: page.items.map((question) =>
                  question._id === variables.targetId
                    ? { ...question, voteScore: result.voteScore }
                    : question,
                ),
              })),
            },
        );
        // Refresh list ordering on the next visit without delaying vote feedback.
        void queryClient.invalidateQueries({
          queryKey: ['questions'],
          refetchType: 'none',
        });
      }
    },
    onError: (caught, variables, context) => {
      if (context) {
        queryClient.setQueryData<QuestionDetail>(
          ['question', context.questionId],
          (current) =>
            updateVoteScore(current, variables.targetId, context.previousScore),
        );
        queryClient.setQueryData<Record<string, number>>(
          context.votesQueryKey,
          (current) => ({
            ...current,
            [variables.targetId]: context.previousActiveVote,
          }),
        );
      }
      setError(
        user ? errorText(caught) : 'Sign in to vote on community content.',
      );
    },
  });
  return { activeVotes, votesUnavailable, votesError, vote };
}
