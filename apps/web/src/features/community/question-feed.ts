import type { Question } from '../../types/models';

export type QuestionFeedPage = {
  items: Question[];
  hasNextPage: boolean;
  nextCursor: string | null;
  headCursor: string | null;
};
