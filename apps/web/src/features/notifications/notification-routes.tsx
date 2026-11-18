import {
  BadgeCheck,
  BookOpen,
  CircleAlert,
  CircleHelp,
  CircleX,
  EyeOff,
  MessageCircleReply,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type { Notification, NotificationType } from '../../types/models';

const icons: Record<NotificationType, LucideIcon> = {
  QUESTION_ANSWERED: MessageCircleReply,
  ANSWER_REPLIED: MessageCircleReply,
  TUTOR_APPLICATION_PENDING: Sparkles,
  COURSE_REVIEW_PENDING: BookOpen,
  COURSE_APPROVED: BadgeCheck,
  COURSE_REJECTED: CircleX,
  COURSE_HIDDEN: EyeOff,
  COURSE_ENROLLED: BookOpen,
  COURSE_PUBLISHED: BookOpen,
  COURSE_UPDATED: BookOpen,
  QUIZ_AVAILABLE: CircleHelp,
  QUIZ_RESULT: CircleHelp,
  SKILL_ESTIMATE_IMPROVED: Sparkles,
  PAYMENT_SUCCESS: Sparkles,
  PAYMENT_FAILED: CircleAlert,
  AI_RECOMMENDATION: Sparkles,
  SYSTEM: Sparkles,
};

export function iconFor(type: NotificationType) {
  // The server may send a type this client does not know yet.
  const Icon = icons[type] ?? Sparkles;
  return <Icon size={17} aria-hidden="true" />;
}

type Route = (entityId?: string) => string | null;
/** Links to the entity when there is one, otherwise to `fallback`. */
const toEntity =
  (path: (id: string) => string, fallback: string | null = null): Route =>
  (id) =>
    id ? path(id) : fallback;
const always =
  (path: string): Route =>
  () =>
    path;

const course = toEntity((id) => `/courses/${id}`);
const studio = toEntity((id) => `/studio?course=${id}`, '/studio');
const question = toEntity((id) => `/questions/${id}`);

const routes: Record<NotificationType, Route> = {
  QUESTION_ANSWERED: question,
  ANSWER_REPLIED: question,
  TUTOR_APPLICATION_PENDING: always('/admin'),
  COURSE_REVIEW_PENDING: toEntity((id) => `/admin?course=${id}`, '/admin'),
  COURSE_APPROVED: studio,
  COURSE_REJECTED: studio,
  COURSE_HIDDEN: studio,
  COURSE_ENROLLED: course,
  COURSE_PUBLISHED: course,
  COURSE_UPDATED: course,
  QUIZ_AVAILABLE: toEntity((id) => `/quizzes/${id}`),
  QUIZ_RESULT: always('/learning/assessments'),
  SKILL_ESTIMATE_IMPROVED: always('/learning'),
  PAYMENT_SUCCESS: toEntity((id) => `/courses/${id}/learn`),
  PAYMENT_FAILED: course,
  AI_RECOMMENDATION: always('/learning'),
  SYSTEM: () => null,
};

export function routeFor(notification: Notification) {
  if (!notification.isAvailable) return null;
  return routes[notification.type]?.(notification.entityId) ?? null;
}
