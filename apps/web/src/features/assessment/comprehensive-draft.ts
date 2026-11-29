const draftKey = 'codenest:comprehensive-assessment-draft';

type Draft = {
  ownerId: string;
  attemptId: string;
  answers: Record<string, number>;
  position: number;
};

function storedDraft(): Draft | null {
  try {
    return JSON.parse(
      sessionStorage.getItem(draftKey) ?? 'null',
    ) as Draft | null;
  } catch {
    return null;
  }
}

export function readComprehensiveDraft(
  ownerId: string,
  attemptId: string,
  questions: { id: string; options: string[] }[],
) {
  const draft = storedDraft();
  if (draft?.ownerId !== ownerId || draft.attemptId !== attemptId)
    return { position: 0, answers: {} as Record<string, number> };

  const answers: Record<string, number> = {};
  for (const { id, options } of questions) {
    const choice = draft.answers?.[id];
    if (Number.isInteger(choice) && choice >= 0 && choice < options.length)
      answers[id] = choice;
  }
  const position =
    Number.isInteger(draft.position) &&
    draft.position >= 0 &&
    draft.position < questions.length
      ? draft.position
      : 0;
  return { position, answers };
}

export function saveComprehensiveDraft(draft: Draft) {
  try {
    sessionStorage.setItem(draftKey, JSON.stringify(draft));
  } catch {
    // Keep the in-memory answers when browser storage is unavailable.
  }
}

export function discardComprehensiveDraft(
  ownerId?: string,
  attemptId?: string,
) {
  const draft = storedDraft();
  if (ownerId !== undefined && draft?.ownerId !== ownerId) return;
  if (attemptId !== undefined && draft?.attemptId !== attemptId) return;
  try {
    sessionStorage.removeItem(draftKey);
  } catch {
    // Browser storage can be disabled.
  }
}

export function discardComprehensiveDraftForOtherOwner(ownerId: string) {
  const draft = storedDraft();
  if (draft && draft.ownerId !== ownerId) discardComprehensiveDraft();
}
