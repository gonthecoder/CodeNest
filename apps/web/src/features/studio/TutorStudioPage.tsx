import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  BookOpen,
  CircleHelp,
  FileCheck2,
  ListChecks,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import { Alert, Loading } from '../../components/ui/Feedback';
import type { BankItem, Course, Tag, TutorQuiz } from '../../types/models';
import { errorText } from '../../utils/format';
import { CourseWorkspace } from './components/CourseWorkspace';
import { QuestionBankWorkspace } from './components/QuestionBankWorkspace';
import { QuizBuilder } from './components/QuizBuilder';
import { TutorAnalytics } from './components/TutorAnalytics';

const tabs = [
  { id: 'courses', label: 'Courses', Icon: BookOpen },
  { id: 'questions', label: 'Question bank', Icon: CircleHelp },
  { id: 'quizzes', label: 'Quiz builder', Icon: ListChecks },
  { id: 'analytics', label: 'Analytics', Icon: BarChart3 },
] as const;
type StudioTab = (typeof tabs)[number]['id'];

export function TutorStudioPage() {
  const { token, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab =
    tabs.find((item) => item.id === searchParams.get('tab'))?.id || 'courses';
  const setTab = (value: StudioTab) => {
    setSearchParams((current) => {
      current.set('tab', value);
      return current;
    });
  };
  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: () => request<Tag[]>('/tags'),
    enabled: tab !== 'analytics',
  });
  const coursesQuery = useQuery({
    queryKey: ['my-courses'],
    queryFn: () => request<Course[]>('/courses/mine', token),
    enabled: Boolean(token) && tab !== 'analytics',
  });
  const bankQuery = useQuery({
    queryKey: ['question-bank'],
    queryFn: () => request<BankItem[]>('/question-bank', token),
    enabled: Boolean(token) && tab !== 'analytics',
  });
  const quizzesQuery = useQuery({
    queryKey: ['tutor-quizzes', user?.id],
    queryFn: () => request<TutorQuiz[]>('/me/tutor-quizzes', token),
    enabled: Boolean(token && user) && tab !== 'analytics',
  });
  const workspaceQueries =
    tab === 'courses'
      ? [tagsQuery, coursesQuery]
      : tab === 'questions'
        ? [tagsQuery, bankQuery, quizzesQuery]
        : [tagsQuery, coursesQuery, bankQuery, quizzesQuery];
  const loadError = workspaceQueries.find((query) => query.error)?.error;
  const isLoading = workspaceQueries.some((query) => query.isLoading);
  const missingData = workspaceQueries.some(
    (query) => query.data === undefined,
  );
  const courses = coursesQuery.data ?? [];
  const bank = bankQuery.data ?? [];
  const quizzes = quizzesQuery.data ?? [];
  const usedQuestionIds = new Set(quizzes.flatMap((quiz) => quiz.questionIds));

  return (
    <Page>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Tutor studio</p>
          <h1>Build learning material with control</h1>
          <p>
            Edit the curriculum, upload lesson media, write questions and
            publish assessments.
          </p>
        </div>
      </div>
      {tab !== 'analytics' && !isLoading && (
        <section
          className="workspace-summary"
          aria-label="Tutor workspace summary"
        >
          <div>
            <BookOpen aria-hidden="true" />
            <span>
              <strong>{coursesQuery.data ? courses.length : '—'}</strong>
              <small>Courses</small>
            </span>
          </div>
          <div>
            <CircleHelp aria-hidden="true" />
            <span>
              <strong>
                {bankQuery.data
                  ? bank.filter((item) => item.status === 'draft').length
                  : '—'}
              </strong>
              <small>Draft questions</small>
            </span>
          </div>
          <div>
            <FileCheck2 aria-hidden="true" />
            <span>
              <strong>
                {quizzesQuery.data
                  ? quizzes.filter((quiz) => quiz.published).length
                  : '—'}
              </strong>
              <small>Published quizzes</small>
            </span>
          </div>
        </section>
      )}
      <div
        className="workspace-tabs"
        role="tablist"
        aria-label="Tutor studio sections"
        onKeyDown={(event) => {
          const index = tabs.findIndex((item) => item.id === tab);
          const next =
            event.key === 'ArrowRight'
              ? (index + 1) % tabs.length
              : event.key === 'ArrowLeft'
                ? (index + tabs.length - 1) % tabs.length
                : event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? tabs.length - 1
                    : null;
          if (next === null) return;
          event.preventDefault();
          setTab(tabs[next].id);
          event.currentTarget
            .querySelectorAll<HTMLButtonElement>('[role="tab"]')
            .item(next)
            ?.focus();
        }}
      >
        {tabs.map(({ id, label, Icon }) => (
          <button
            key={id}
            id={`studio-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`studio-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className={tab === id ? 'workspace-tab active' : 'workspace-tab'}
            onClick={() => setTab(id)}
          >
            <Icon aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {tabs.map(({ id }) => (
        <div
          key={id}
          id={`studio-panel-${id}`}
          className="studio-tab-panel"
          role="tabpanel"
          aria-labelledby={`studio-tab-${id}`}
          tabIndex={0}
          hidden={tab !== id}
        >
          {tab === id &&
            (id === 'analytics' ? (
              <TutorAnalytics onManageCourses={() => setTab('courses')} />
            ) : (
              <>
                {loadError && (
                  <Alert>
                    {errorText(loadError)}{' '}
                    <button
                      type="button"
                      className="button small secondary"
                      onClick={() => {
                        for (const query of workspaceQueries)
                          if (query.error) void query.refetch();
                      }}
                    >
                      Retry workspace
                    </button>
                  </Alert>
                )}
                {isLoading ? (
                  <Loading />
                ) : missingData ? null : (
                  <>
                    {id === 'courses' && (
                      <CourseWorkspace
                        courses={courses}
                        tags={tagsQuery.data ?? []}
                        token={token}
                        initialCourseId={
                          searchParams.get('course') || undefined
                        }
                      />
                    )}
                    {id === 'questions' && (
                      <QuestionBankWorkspace
                        items={bank}
                        tags={tagsQuery.data ?? []}
                        usedQuestionIds={usedQuestionIds}
                        token={token}
                      />
                    )}
                    {id === 'quizzes' && (
                      <QuizBuilder
                        items={bank}
                        courses={courses}
                        tags={tagsQuery.data ?? []}
                        quizzes={quizzes}
                        token={token}
                        ownerId={user?.id}
                      />
                    )}
                  </>
                )}
              </>
            ))}
        </div>
      ))}
    </Page>
  );
}
