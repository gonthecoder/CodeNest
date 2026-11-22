import {
  ArrowRight,
  Award,
  BookOpenCheck,
  CheckCircle2,
  FileText,
  GraduationCap,
  LibraryBig,
  MessageSquareText,
  Target,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/ui/Feedback';
import type {
  AssessmentTag,
  QuizHistoryAttempt,
  Tag,
} from '../../types/models';

export type Study = {
  id: string;
  course: {
    id: string;
    title: string;
    summary: string;
    difficulty: string;
    tutor?: { id: string; displayName: string };
    tags: Tag[];
  };
  completedLessons: number;
  lessonCount: number;
  progressPercent: number;
  lastActivityAt?: string;
};

export type TopicScore = { tag: AssessmentTag; score: number };
export type Contribution = {
  type: 'question' | 'answer';
  id: string;
  questionId: string;
  title: string;
  excerpt: string;
  createdAt?: string;
};
export type ContributionSummary = {
  questionCount: number;
  answerCount: number;
  acceptedAnswers: number;
  recent: Contribution[];
};
export type ProfileOverview = {
  summary: {
    enrolledCourses: number;
    completedLessons: number;
    averageProgress: number;
    followedSubjects: number;
  };
  currentStudies: Study[];
  followedSubjects: Tag[];
  suggestedSubjects: (Tag & { reason: string })[];
  assessments: {
    attempts: QuizHistoryAttempt[];
    topicScores: TopicScore[];
    strengths: TopicScore[];
    developmentAreas: TopicScore[];
  };
  contributions: ContributionSummary;
};

export function ProfileStats({ overview }: { overview?: ProfileOverview }) {
  const stats = [
    {
      label: 'Enrolled courses',
      value: overview?.summary.enrolledCourses || 0,
      icon: <LibraryBig />,
    },
    {
      label: 'Lessons completed',
      value: overview?.summary.completedLessons || 0,
      icon: <BookOpenCheck />,
    },
    {
      label: 'Average progress',
      value: `${overview?.summary.averageProgress || 0}%`,
      icon: <Target />,
    },
    {
      label: 'Followed subjects',
      value: overview?.summary.followedSubjects || 0,
      icon: <GraduationCap />,
    },
  ];
  return (
    <section className="profile-stat-grid" aria-label="Learning overview">
      {stats.map((stat) => (
        <div key={stat.label}>
          {stat.icon}
          <span>
            <strong>{stat.value}</strong>
            <small>{stat.label}</small>
          </span>
        </div>
      ))}
    </section>
  );
}

export function ProfileSection({
  id,
  eyebrow,
  title,
  icon,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="profile-section"
      aria-labelledby={`${id}-title`}
    >
      <header>
        <span>{icon}</span>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 id={`${id}-title`}>{title}</h2>
        </div>
      </header>
      {children}
    </section>
  );
}

export function AssessmentSection({
  overview,
}: {
  overview?: ProfileOverview;
}) {
  const assessments = overview?.assessments;
  return (
    <ProfileSection
      id="assessments"
      eyebrow="Learning evidence"
      title="Assessment record"
      icon={<Award />}
    >
      <Link className="inline-link" to="/learning/assessments">
        View all quiz history & topic performance <ArrowRight size={16} />
      </Link>
      {assessments?.attempts.length ? (
        <>
          <div className="assessment-signal-grid">
            <SignalList
              title="Demonstrated strengths"
              icon={<CheckCircle2 />}
              items={assessments.strengths}
            />
            <SignalList
              title="Areas for development"
              icon={<Target />}
              items={assessments.developmentAreas}
            />
          </div>
          <div className="assessment-history">
            <h3>Recent attempts</h3>
            {assessments.attempts.map((attempt) => (
              <article key={attempt.id}>
                <div>
                  <strong>{attempt.quiz.title}</strong>
                  <small>{formatDate(attempt.createdAt)}</small>
                </div>
                <div className="attempt-topics">
                  {attempt.tagScores.map((item) => (
                    <span key={item.tag._id}>
                      {item.tag.name} · {item.score}%
                    </span>
                  ))}
                </div>
                <strong className="attempt-score">
                  {attempt.score === null ? '—' : `${attempt.score}%`}
                </strong>
              </article>
            ))}
          </div>
        </>
      ) : (
        <EmptyState
          icon={<Award />}
          title="No assessment evidence yet"
          action={
            <Link className="button" to="/quizzes">
              Take an assessment
            </Link>
          }
        >
          Complete a formative assessment to see topic-level strengths and areas
          for development.
        </EmptyState>
      )}
    </ProfileSection>
  );
}

export function SignalList({
  title,
  icon,
  items,
}: {
  title: string;
  icon: ReactNode;
  items: TopicScore[];
}) {
  return (
    <div className="assessment-signal">
      <h3>
        {icon} {title}
      </h3>
      {items.length ? (
        items.map((item) => (
          <div key={item.tag._id}>
            <span>{item.tag.name}</span>
            <strong>{item.score}%</strong>
          </div>
        ))
      ) : (
        <p>More evidence is needed.</p>
      )}
    </div>
  );
}

export function ContributionSection({
  contributions,
}: {
  contributions?: ContributionSummary;
}) {
  return (
    <ProfileSection
      id="contributions"
      eyebrow="Knowledge community"
      title="Community contributions"
      icon={<MessageSquareText />}
    >
      <div className="contribution-stats">
        <span>
          <strong>{contributions?.questionCount || 0}</strong> Questions
        </span>
        <span>
          <strong>{contributions?.answerCount || 0}</strong> Answers
        </span>
        <span>
          <strong>{contributions?.acceptedAnswers || 0}</strong> Accepted
          answers
        </span>
      </div>
      {contributions?.recent.length ? (
        <div className="contribution-list">
          {contributions.recent.map((item) => (
            <Link
              key={`${item.type}-${item.id}`}
              to={`/questions/${item.questionId}`}
            >
              <span>
                {item.type === 'question' ? (
                  <FileText />
                ) : (
                  <MessageSquareText />
                )}
              </span>
              <div>
                <small>
                  {item.type} · {formatDate(item.createdAt)}
                </small>
                <strong>{item.title}</strong>
                <p>{item.excerpt}</p>
              </div>
              <ArrowRight />
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<MessageSquareText />}
          title="No community contributions yet"
          action={
            <Link className="button secondary" to="/questions">
              Visit the knowledge forum
            </Link>
          }
        >
          Ask a focused question or contribute an explanation to the community.
        </EmptyState>
      )}
    </ProfileSection>
  );
}

export function DataControl({
  icon,
  title,
  copy,
  action,
  onClick,
  danger = false,
}: {
  icon: ReactNode;
  title: string;
  copy: string;
  action: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <article className={danger ? 'data-control danger' : 'data-control'}>
      <span>{icon}</span>
      <div>
        <h3>{title}</h3>
        <p>{copy}</p>
      </div>
      <button
        className={danger ? 'button danger small' : 'button secondary small'}
        type="button"
        onClick={onClick}
      >
        {action}
      </button>
    </article>
  );
}

export function Avatar({
  name,
  url,
  size = 'normal',
}: {
  name: string;
  url?: string;
  size?: 'normal' | 'large';
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const imageUrl = url !== failedUrl ? url : undefined;
  return (
    <span
      className={`profile-avatar ${size}`}
      aria-hidden={imageUrl ? undefined : 'true'}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={`${name} profile`}
          loading={size === 'large' ? undefined : 'lazy'}
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

export const formatDate = (value?: string) =>
  value
    ? new Intl.DateTimeFormat('en', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date(value))
    : 'Date unavailable';
