import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Notification, NotificationType } from '../../types/models';
import { iconFor, routeFor } from './notification-routes';

const notification = (
  type: string,
  entityId?: string,
  isAvailable = true,
): Notification =>
  ({
    id: 'n1',
    recipientId: 'u1',
    actor: null,
    type,
    title: 'Title',
    entityType: 'course',
    entityId,
    metadata: {},
    isRead: false,
    isAvailable,
  }) as unknown as Notification;

// [type, route with entity "e1", route without an entity]
const routes: [NotificationType, string | null, string | null][] = [
  ['QUESTION_ANSWERED', '/questions/e1', null],
  ['ANSWER_REPLIED', '/questions/e1', null],
  ['TUTOR_APPLICATION_PENDING', '/admin', '/admin'],
  ['COURSE_REVIEW_PENDING', '/admin?course=e1', '/admin'],
  ['COURSE_APPROVED', '/studio?course=e1', '/studio'],
  ['COURSE_REJECTED', '/studio?course=e1', '/studio'],
  ['COURSE_HIDDEN', '/studio?course=e1', '/studio'],
  ['COURSE_ENROLLED', '/courses/e1', null],
  ['COURSE_PUBLISHED', '/courses/e1', null],
  ['COURSE_UPDATED', '/courses/e1', null],
  ['QUIZ_AVAILABLE', '/quizzes/e1', null],
  ['QUIZ_RESULT', '/learning/assessments', '/learning/assessments'],
  ['SKILL_ESTIMATE_IMPROVED', '/learning', '/learning'],
  ['PAYMENT_SUCCESS', '/courses/e1/learn', null],
  ['PAYMENT_FAILED', '/courses/e1', null],
  ['AI_RECOMMENDATION', '/learning', '/learning'],
  ['SYSTEM', null, null],
];

const icons: [NotificationType, string][] = [
  ['QUESTION_ANSWERED', 'lucide-message-circle-reply'],
  ['ANSWER_REPLIED', 'lucide-message-circle-reply'],
  ['TUTOR_APPLICATION_PENDING', 'lucide-sparkles'],
  ['COURSE_REVIEW_PENDING', 'lucide-book-open'],
  ['COURSE_APPROVED', 'lucide-badge-check'],
  ['COURSE_REJECTED', 'lucide-circle-x'],
  ['COURSE_HIDDEN', 'lucide-eye-off'],
  ['COURSE_ENROLLED', 'lucide-book-open'],
  ['COURSE_PUBLISHED', 'lucide-book-open'],
  ['COURSE_UPDATED', 'lucide-book-open'],
  ['QUIZ_AVAILABLE', 'lucide-circle-question-mark'],
  ['QUIZ_RESULT', 'lucide-circle-question-mark'],
  ['SKILL_ESTIMATE_IMPROVED', 'lucide-sparkles'],
  ['PAYMENT_SUCCESS', 'lucide-sparkles'],
  ['PAYMENT_FAILED', 'lucide-circle-alert'],
  ['AI_RECOMMENDATION', 'lucide-sparkles'],
  ['SYSTEM', 'lucide-sparkles'],
];

const iconClass = (type: string) =>
  render(<>{iconFor(type as NotificationType)}</>)
    .container.querySelector('svg')
    ?.getAttribute('class');

describe('routeFor', () => {
  it.each(routes)('%s', (type, withEntity, withoutEntity) => {
    expect(routeFor(notification(type, 'e1'))).toBe(withEntity);
    expect(routeFor(notification(type))).toBe(withoutEntity);
  });

  it('never routes to an unavailable entity', () => {
    for (const [type] of routes)
      expect(routeFor(notification(type, 'e1', false))).toBeNull();
  });

  it('ignores a type this client does not know yet', () => {
    expect(routeFor(notification('SOMETHING_NEW', 'e1'))).toBeNull();
  });
});

describe('iconFor', () => {
  it.each(icons)('%s', (type, icon) => {
    expect(iconClass(type)).toContain(icon);
  });

  it('falls back to the generic icon for an unknown type', () => {
    expect(iconClass('SOMETHING_NEW')).toContain('lucide-sparkles');
  });
});
