import {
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
  type InfiniteData,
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
import { io } from 'socket.io-client';
import { apiUrl, request } from '../../api';
import { useAuth } from '../../auth';
import type { Notification, NotificationType } from '../../types/models';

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
  if (notification.type === 'QUIZ_RESULT') return '/dashboard';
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
  if (notification.type === 'AI_RECOMMENDATION') return '/dashboard';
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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [actionError, setActionError] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const firstTabRef = useRef<HTMLButtonElement>(null);
  const receivedIds = useRef(new Set<string>());

  const unread = useQuery({
    queryKey: ['notification-count', user?.id],
    queryFn: () =>
      request<{ count: number }>('/notifications/unread-count', token),
    enabled: Boolean(token && user),
    staleTime: 30_000,
  });
  const notifications = useInfiniteQuery({
    queryKey: ['notifications', user?.id, filter],
    queryFn: ({ pageParam }) =>
      request<NotificationPage>(
        `/notifications?filter=${filter}&page=${pageParam}&limit=20`,
        token,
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
    if (!token || !user) return;
    const socket = io(apiUrl(''), {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    socket.on('notification:new', (notification: Notification) => {
      const current = queryClient.getQueryData<InfiniteData<NotificationPage>>([
        'notifications',
        user.id,
        'all',
      ]);
      const alreadyPresent = current?.pages.some((page) =>
        page.items.some((item) => item.id === notification.id),
      );
      if (alreadyPresent || receivedIds.current.has(notification.id)) return;
      receivedIds.current.add(notification.id);
      queryClient.setQueryData<{ count: number }>(
        ['notification-count', user.id],
        (current) => ({ count: (current?.count || 0) + 1 }),
      );
      for (const listFilter of ['all', 'unread'] as const) {
        queryClient.setQueryData<InfiniteData<NotificationPage>>(
          ['notifications', user.id, listFilter],
          (current) => {
            if (
              !current ||
              current.pages[0].items.some((item) => item.id === notification.id)
            )
              return current;
            const pages = current.pages.map((page, index) =>
              index === 0
                ? {
                    ...page,
                    items: [notification, ...page.items],
                    total: page.total + 1,
                  }
                : page,
            );
            return { ...current, pages };
          },
        );
      }
    });
    socket.on('connect', () => {
      void queryClient.invalidateQueries({
        queryKey: ['notification-count', user.id],
      });
      void queryClient.invalidateQueries({
        queryKey: ['notifications', user.id],
      });
    });
    return () => {
      socket.disconnect();
    };
  }, [queryClient, token, user]);

  useEffect(() => {
    if (!open) return;
    firstTabRef.current?.focus();
    const handlePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointer);
    return () => document.removeEventListener('pointerdown', handlePointer);
  }, [open]);

  const updateReadCache = (id: string) => {
    queryClient.setQueryData<InfiniteData<NotificationPage>>(
      ['notifications', user?.id, 'all'],
      (current) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                items: page.items.map((item) =>
                  item.id === id ? { ...item, isRead: true } : item,
                ),
              })),
            }
          : current,
    );
    queryClient.setQueryData<InfiniteData<NotificationPage>>(
      ['notifications', user?.id, 'unread'],
      (current) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                items: page.items.filter((item) => item.id !== id),
                total: Math.max(
                  0,
                  page.total -
                    (page.items.some((item) => item.id === id) ? 1 : 0),
                ),
              })),
            }
          : current,
    );
    queryClient.setQueryData<{ count: number }>(
      ['notification-count', user?.id],
      (current) => ({ count: Math.max(0, (current?.count || 0) - 1) }),
    );
  };

  const markRead = useMutation({
    mutationFn: (id: string) =>
      request<Notification>(`/notifications/${id}/read`, token, {
        method: 'PATCH',
      }),
    onMutate: () => setActionError(''),
    onError: () => {
      setActionError(
        'That notification could not be updated. Please try again.',
      );
      void queryClient.invalidateQueries({
        queryKey: ['notifications', user?.id],
      });
      void queryClient.invalidateQueries({
        queryKey: ['notification-count', user?.id],
      });
    },
  });
  const markAll = useMutation({
    mutationFn: () =>
      request('/notifications/read-all', token, { method: 'PATCH' }),
    onMutate: () => setActionError(''),
    onSuccess: () => {
      queryClient.setQueryData<{ count: number }>(
        ['notification-count', user?.id],
        { count: 0 },
      );
      void queryClient.invalidateQueries({
        queryKey: ['notifications', user?.id],
      });
    },
    onError: () =>
      setActionError('Notifications could not be updated. Please try again.'),
  });

  const choose = async (item: Notification) => {
    if (!item.isRead) {
      updateReadCache(item.id);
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
    if (event.key === 'Escape') {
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
            role="tablist"
            aria-label="Notification filter"
          >
            {(['all', 'unread'] as const).map((value, index) => (
              <button
                key={value}
                ref={index === 0 ? firstTabRef : undefined}
                type="button"
                role="tab"
                aria-selected={filter === value}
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
            {notifications.isLoading ? (
              <p className="notification-empty">Loading notifications…</p>
            ) : notifications.isError ? (
              <p className="notification-empty">
                Notifications could not be loaded.
              </p>
            ) : !items.length ? (
              <p className="notification-empty">
                {filter === 'unread'
                  ? "You're all caught up."
                  : 'No notifications yet.'}
              </p>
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
                        {item.actor?.avatarUrl ? (
                          <img src={item.actor.avatarUrl} alt="" />
                        ) : item.actor ? (
                          item.actor.displayName.slice(0, 1).toUpperCase()
                        ) : (
                          iconFor(item.type)
                        )}
                      </span>
                      <span className="notification-copy">
                        <strong>
                          {labels[item.type](item.actor?.displayName)}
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
