import type { ApiError } from '../../api';
import { errorText } from '../../utils/format';
import type { AssistantMessage, MessagePage } from './types';

/**
 * The messages of the current conversation, oldest first, once each.
 * Pages arrive newest first and can overlap after a refetch.
 */
export function conversationMessages(
  pages: MessagePage[] | undefined,
  conversationId: string | null | undefined,
): AssistantMessage[] {
  return [
    ...new Map(
      [...(pages || [])]
        .reverse()
        .filter((page) => page.conversationId === conversationId)
        .flatMap((page) => page.items)
        .map((message) => [message.id, message]),
    ).values(),
  ];
}

/** What to tell the learner when an advisor action fails. */
export function advisorErrorMessage(error: unknown) {
  if (!error) return '';
  const apiError = error as ApiError;
  if (apiError.status === 409)
    return 'Your learning state changed or another reply is in progress. The latest state has been requested. Review it before trying again.';
  if (apiError.code === 'REQUEST_TIMEOUT' || apiError.code === 'NETWORK_ERROR')
    return 'The reply could not be confirmed. Check the saved conversation and processing status before sending again.';
  if (apiError.status === 429)
    return 'Too many requests. Wait a minute, then try again.';
  return errorText(error);
}
