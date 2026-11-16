import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  Bell,
  BellRing,
  BadgeCheck,
  BookOpen,
  CheckCheck,
  CircleAlert,
  CircleHelp,
  CircleX,
  EyeOff,
  MessageCircleReply,
  Sparkles,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { request } from '../../api';
import { useSessionSocket } from '../../socket';
import { useAuth } from '../../auth';
import type { Notification, NotificationType } from '../../types/models';
import { resetAssessmentQueries } from '../assessment/assessment-queries';

type NotificationPage = {
  items: Notification[];
  page: number;
  total: number;
  pageCount: number;
};

const labels: Record<NotificationType, (actor?: string) => string> = {
  QUESTION_ANSWERED: (actor) => `${actor || 'Someone'} answered your question`,
  ANSWER_REPLIED: (actor) => `${actor || 'Someone'} replied to your answer`,
  TUTOR_APPLICATION_PENDING: (actor) =>
    `${actor || 'A user'} applied to become a tutor`,
  COURSE_REVIEW_PENDING: (actor) =>
    `${actor || 'A tutor'} submitted a course for review`,
  COURSE_APPROVED: () => 'Your course was approved',
  COURSE_REJECTED: () => 'Your course needs changes',
  COURSE_HIDDEN: () => 'Your course was hidden',
  COURSE_ENROLLED: (actor) => `${actor || 'A student'} enrolled in your course`,
  COURSE_PUBLISHED: (actor) => `${actor || 'A tutor'} published a new course`,
  COURSE_UPDATED: (actor) => `${actor || 'A tutor'} updated your course`,
  QUIZ_AVAILABLE: (actor) => `${actor || 'A tutor'} published a new quiz`,
  QUIZ_RESULT: () => 'Your quiz result is available',
  SKILL_ESTIMATE_IMPROVED: () => 'Skill estimate updated',
  PAYMENT_SUCCESS: () => 'Your payment was confirmed',
  PAYMENT_FAILED: () => 'Your course checkout expired',
  AI_RECOMMENDATION: () => 'A new course recommendation is ready',
  SYSTEM: () => 'CodeNest system notification',
};

function iconFor(type: NotificationType) {
  if (type === 'QUESTION_ANSWERED' || type === 'ANSWER_REPLIED')
    return <MessageCircleReply size={17} aria-hidden="true" />;
  if (type === 'COURSE_APPROVED')
    return <BadgeCheck size={17} aria-hidden="true" />;
  if (type === 'COURSE_REJECTED')
    return <CircleX size={17} aria-hidden="true" />;
  if (type === 'COURSE_HIDDEN') return <EyeOff size={17} aria-hidden="true" />;
  if (
    type === 'COURSE_REVIEW_PENDING' ||
    type === 'COURSE_ENROLLED' ||
    type === 'COURSE_PUBLISHED' ||
    type === 'COURSE_UPDATED'
  )
    return <BookOpen size={17} aria-hidden="true" />;
  if (type === 'QUIZ_AVAILABLE' || type === 'QUIZ_RESULT')
    return <CircleHelp size={17} aria-hidden="true" />;
  if (type === 'PAYMENT_FAILED')
    return <CircleAlert size={17} aria-hidden="true" />;
  return <Sparkles size={17} aria-hidden="true" />;
}

function routeFor(notification: Notification) {
  if (!notification.isAvailable) return null;
  if (notification.type === 'TUTOR_APPLICATION_PENDING') return '/admin';
  if (notification.type === 'COURSE_REVIEW_PENDING')
    return notification.entityId
      ? `/admin?course=${notification.entityId}`
      : '/admin';
  if (
    notification.type === 'QUESTION_ANSWERED' ||
    notification.type === 'ANSWER_REPLIED'
  )
    return notification.entityId ? `/questions/${notification.entityId}` : null;
  if (notification.type === 'QUIZ_AVAILABLE')
    return notification.entityId ? `/quizzes/${notification.entityId}` : null;
  if (notification.type === 'QUIZ_RESULT') return '/learning/assessments';
  if (notification.type === 'SKILL_ESTIMATE_IMPROVED') return '/learning';
  if (
    notification.type === 'COURSE_APPROVED' ||
    notification.type === 'COURSE_REJECTED' ||
    notification.type === 'COURSE_HIDDEN'
  )
    return notification.entityId
      ? `/studio?course=${notification.entityId}`
      : '/studio';
  if (notification.type === 'PAYMENT_SUCCESS')
    return notification.entityId
      ? `/courses/${notification.entityId}/learn`
      : null;
  if (
    notification.type === 'COURSE_ENROLLED' ||
    notification.type === 'COURSE_PUBLISHED' ||
    notification.type === 'COURSE_UPDATED' ||
    notification.type === 'PAYMENT_FAILED'
  )
    return notification.entityId ? `/courses/${notification.entityId}` : null;
  if (notification.type === 'AI_RECOMMENDATION') return '/learning';
  return null;
}

function detailFor(notification: Notification) {
  const label = notification.entityLabel || notification.title;
  const reviewNote = notification.metadata.reviewNote;
  if (
    (notification.type === 'COURSE_APPROVED' ||
      notification.type === 'COURSE_REJECTED' ||
      notification.type === 'COURSE_HIDDEN') &&
    typeof reviewNote === 'string' &&
    reviewNote.trim()
  )
    return `${label} — ${reviewNote.trim()}`;
  return label;
}

function NotificationAvatar({ item }: { item: Notification }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const url = item.actor?.avatarUrl;
  return url && url !== failedUrl ? (
    <img src={url} alt="" onError={() => setFailedUrl(url)} />
  ) : item.actor ? (
    item.actor.displayName.slice(0, 1).toUpperCase()
  ) : (
    iconFor(item.type)
  );
}

function relativeTime(value: string) {
  const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  const [unit, size] = units.find(([, size]) => Math.abs(seconds) >= size) || [
    'second',
    1,
  ];
  return formatter.format(Math.round(seconds / size), unit);
}

function groupFor(item: Notification) {
  if (!item.isRead) return 'New';
  const created = new Date(item.createdAt);
  const today = new Date();
  const startToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  const startYesterday = new Date(startToday);
  startYesterday.setDate(startYesterday.getDate() - 1);
  if (created >= startToday) return 'Today';
  if (created >= startYesterday) return 'Yesterday';
  return 'Earlier';
}

const groupOrder = ['New', 'Today', 'Yesterday', 'Earlier'];

export function NotificationBell() {
  const { token, user } = useAuth();
  const socket = useSessionSocket();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [actionError, setActionError] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const firstFilterRef = useRef<HTMLButtonElement>(null);
  const userId = user?.id;
  const refreshNotifications = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notifications', userId] }),
        queryClient.invalidateQueries({
          queryKey: ['notification-count', userId],
        }),
      ]),
    [queryClient, userId],
  );

  const unread = useQuery({
    queryKey: ['notification-count', user?.id],
    queryFn: ({ signal }) =>
      request<{ count: number }>('/notifications/unread-count', token, {
        signal,
      }),
    enabled: Boolean(token && user),
    staleTime: 30_000,
  });
  const notifications = useInfiniteQuery({
    queryKey: ['notifications', user?.id, filter],
    queryFn: ({ pageParam, signal }) =>
      request<NotificationPage>(
        `/notifications?filter=${filter}&page=${pageParam}&limit=20`,
        token,
        { signal },
      ),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.page < last.pageCount ? last.page + 1 : undefined,
    enabled: Boolean(open && token && user),
  });
  const items = useMemo(
    () => notifications.data?.pages.flatMap((page) => page.items) || [],
    [notifications.data],
  );
  const groups = useMemo(() => {
    const result = new Map<string, Notification[]>();
    for (const item of items) {
      const name = groupFor(item);
      result.set(name, [...(result.get(name) || []), item]);
    }
    return groupOrder.flatMap((name) =>
      result.has(name) ? [[name, result.get(name)!] as const] : [],
    );
  }, [items]);

  useEffect(() => {
    if (!socket || !userId) return;
    const refresh = () => {
      void refreshNotifications();
    };
    const refreshAfterAssessment = (reason?: string) => {
      if (reason === 'assessments-cleared') {
        void resetAssessmentQueries(queryClient, userId);
        return;
      }
      void Promise.all([
        queryClient.cancelQueries({ queryKey: ['notifications', userId] }),
        queryClient.cancelQueries({
          queryKey: ['notification-count', userId],
        }),
      ]).then(refresh);
    };
    socket.on('notification:new', refresh);
    socket.on('notifications:changed', refreshAfterAssessment);
    socket.on('connect', refresh);
    if (socket.connected) refresh();
    return () => {
      socket.off('notification:new', refresh);
      socket.off('notifications:changed', refreshAfterAssessment);
      socket.off('connect', refresh);
    };
  }, [queryClient, refreshNotifications, socket, userId]);

  useEffect(() => {
    if (!open) return;
    firstFilterRef.current?.focus();
    const handlePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointer);
    return () => document.removeEventListener('pointerdown', handlePointer);
  }, [open]);

  const markRead = useMutation({
    mutationFn: (id: string) =>
      request<Notification>(`/notifications/${id}/read`, token, {
        method: 'PATCH',
      }),
    onMutate: () => setActionError(''),
    onSuccess: refreshNotifications,
    onError: () => {
      setActionError(
        'That notification could not be updated. Please try again.',
      );
    },
  });
  const markAll = useMutation({
    mutationFn: () =>
      request('/notifications/read-all', token, { method: 'PATCH' }),
    onMutate: () => setActionError(''),
    onSuccess: refreshNotifications,
    onError: () =>
      setActionError('Notifications could not be updated. Please try again.'),
  });

  const choose = async (item: Notification) => {
    if (!item.isRead) {
      try {
        await markRead.mutateAsync(item.id);
      } catch {
        return;
      }
    }
    const route = routeFor(item);
    if (route) {
      setOpen(false);
      navigate(route);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      rootRef.current
        ?.querySelector<HTMLButtonElement>('.notification-trigger')
        ?.focus();
    }
  };

  if (!user || !token) return null;
  const count = unread.data?.count || 0;

  return (
    <div className="notification-root" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        className="icon-button notification-trigger"
        type="button"
        aria-label={`Notifications${count ? `, ${count} unread` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {count ? <BellRing aria-hidden="true" /> : <Bell aria-hidden="true" />}
        <span className="notification-label">Notifications</span>
        {count > 0 && (
          <span className="notification-badge">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      {open && (
        <section
          className="notification-panel"
          role="dialog"
          aria-label="Notifications"
        >
          <header className="notification-heading">
            <div>
              <p className="eyebrow">Your activity</p>
              <h2>Notifications</h2>
            </div>
            <button
              className="notification-read-all"
              type="button"
              disabled={!count || markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              <CheckCheck size={17} aria-hidden="true" /> Mark all as read
            </button>
          </header>
          <div
            className="notification-tabs"
            role="group"
            aria-label="Notification filter"
          >
            {(['all', 'unread'] as const).map((value, index) => (
              <button
                key={value}
                ref={index === 0 ? firstFilterRef : undefined}
                type="button"
                aria-pressed={filter === value}
                className={filter === value ? 'active' : ''}
                onClick={() => setFilter(value)}
              >
                {value === 'all' ? 'All' : 'Unread'}
              </button>
            ))}
          </div>
          <div className="notification-scroll" aria-live="polite">
            {actionError && (
              <p className="notification-error" role="alert">
                {actionError}
              </p>
            )}
            {notifications.isError && (
              <div className="notification-error" role="alert">
                <p>Notifications could not be loaded.</p>
                <button
                  className="button secondary small"
                  type="button"
                  disabled={notifications.isFetching}
                  onClick={() => void notifications.refetch()}
                >
                  {notifications.isFetching ? 'Retrying…' : 'Try again'}
                </button>
              </div>
            )}
            {notifications.isLoading ? (
              <p className="notification-empty">Loading notifications…</p>
            ) : !items.length ? (
              !notifications.isError && (
                <p className="notification-empty">
                  {filter === 'unread'
                    ? "You're all caught up."
                    : 'No notifications yet.'}
                </p>
              )
            ) : (
              groups.map(([name, group]) => (
                <section
                  className="notification-group"
                  key={name}
                  aria-labelledby={`group-${name}`}
                >
                  <h3 id={`group-${name}`}>{name}</h3>
                  {group.map((item) => (
                    <button
                      className={`notification-item${item.isRead ? '' : ' unread'}`}
                      type="button"
                      key={item.id}
                      onClick={() => void choose(item)}
                    >
                      <span className="notification-avatar" aria-hidden="true">
                        <NotificationAvatar item={item} />
                      </span>
                      <span className="notification-copy">
                        <strong>
                          {item.type === 'COURSE_ENROLLED' &&
                          item.metadata.source === 'paid'
                            ? `${item.actor?.displayName || 'A student'} bought your course`
                            : labels[item.type](item.actor?.displayName)}
                        </strong>
                        <span>
                          {item.isAvailable
                            ? detailFor(item)
                            : 'This content is no longer available.'}
                        </span>
                        <time dateTime={item.createdAt}>
                          {relativeTime(item.createdAt)}
                        </time>
                      </span>
                      {!item.isRead && (
                        <span
                          className="notification-dot"
                          aria-label="Unread"
                        />
                      )}
                    </button>
                  ))}
                </section>
              ))
            )}
            {notifications.hasNextPage && (
              <button
                className="notification-load-more"
                type="button"
                disabled={notifications.isFetchingNextPage}
                onClick={() => void notifications.fetchNextPage()}
              >
                {notifications.isFetchingNextPage
                  ? 'Loading…'
                  : 'View older notifications'}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
