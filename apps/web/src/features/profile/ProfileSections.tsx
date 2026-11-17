import {
  ArrowRight,
  Award,
  BookOpenCheck,
  CheckCircle2,
  CircleUserRound,
  FileText,
  GraduationCap,
  LibraryBig,
  Mail,
  MessageSquareText,
  RotateCcw,
  ShieldCheck,
  Target,
  Trash2,
  UserRoundCheck,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { User } from '../../auth';
import { EmptyState } from '../../components/ui/Feedback';
import type {
  AssessmentTag,
  QuizHistoryAttempt,
  Tag,
} from '../../types/models';
import { OverallAssessmentStatus } from '../assessment/ComprehensiveAssessmentCard';
import type { ClearLearningScope } from './learning-data';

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
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

export function AcademicProfileSection({
  user,
  saving,
  saveAcademicProfile,
}: {
  user: User | null;
  saving: boolean;
  saveAcademicProfile: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <ProfileSection
      id="academic-profile"
      eyebrow="Academic identity"
      title={
        user?.role === 'tutor' ? 'Tutor biography' : 'Personal academic profile'
      }
      icon={<CircleUserRound />}
    >
      <form
        key={user?.id}
        className="profile-form"
        onSubmit={saveAcademicProfile}
      >
        <div className="profile-form-grid">
          <label>
            Display name
            <input
              name="displayName"
              defaultValue={user?.displayName}
              required
              autoComplete="name"
            />
          </label>
          <label>
            Self-reported programming level
            <select
              name="skillLevel"
              defaultValue={user?.skillLevel || 'beginner'}
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </label>
          <label>
            Institution or organisation
            <input
              name="institution"
              defaultValue={user?.institution || ''}
              maxLength={160}
            />
          </label>
          <label>
            Programme or field of study
            <input
              name="fieldOfStudy"
              defaultValue={user?.fieldOfStudy || ''}
              maxLength={160}
            />
          </label>
          <label className="profile-form-wide">
            Short biography
            <textarea
              name="shortBio"
              defaultValue={user?.shortBio || ''}
              maxLength={600}
              rows={5}
              placeholder="Describe your academic background and current interests."
            />
            <small>
              Up to 600 characters. Public on your member profile; tutor
              profiles require approval.
            </small>
          </label>
          <label className="profile-form-wide">
            Areas of expertise or focus
            <input
              name="areasOfExpertise"
              defaultValue={(user?.areasOfExpertise || []).join(', ')}
              placeholder="e.g. Web accessibility, TypeScript, distributed systems"
            />
            <small>Separate up to 12 areas with commas.</small>
          </label>
        </div>
        <OverallAssessmentStatus />
        <button className="button" disabled={saving}>
          {saving ? 'Saving…' : 'Save academic profile'}
        </button>
      </form>
    </ProfileSection>
  );
}

export function AccountSection({
  user,
  setClearScope,
}: {
  user: User | null;
  setClearScope: (scope: ClearLearningScope) => void;
}) {
  return (
    <ProfileSection
      id="account"
      eyebrow="Account & privacy"
      title="Control your account data"
      icon={<ShieldCheck />}
    >
      <div className="account-facts">
        <div>
          <Mail />
          <span>
            <small>Email</small>
            <strong>{user?.email}</strong>
          </span>
        </div>
        <div>
          <CheckCircle2 />
          <span>
            <small>Verification</small>
            <strong>{user?.emailVerified ? 'Verified' : 'Pending'}</strong>
          </span>
        </div>
        <div>
          <GraduationCap />
          <span>
            <small>Account role</small>
            <strong>{user?.role}</strong>
          </span>
        </div>
        {user?.role === 'tutor' && (
          <div>
            <UserRoundCheck />
            <span>
              <small>Tutor approval</small>
              <strong>{user.tutorApproval}</strong>
            </span>
          </div>
        )}
      </div>
      <div className="privacy-note">
        <ShieldCheck />
        <div>
          <strong>Your private learning record remains private.</strong>
          <p>
            Your name, role, photo, biography, institution, field of study,
            expertise, and community contributions are public. Email,
            enrolments, progress, assessment history, and learning interests
            remain private. Approved tutors also show their published courses;
            tutor profiles remain unavailable until approval.
          </p>
        </div>
      </div>
      <div className="learning-data-controls">
        <DataControl
          icon={<RotateCcw />}
          title="Course progress"
          copy="Reset lesson progress while keeping every enrolment."
          action="Reset progress"
          onClick={() => setClearScope('progress')}
        />
        <DataControl
          icon={<Award />}
          title="Assessment history"
          copy="Remove quiz attempts and topic-level assessment evidence."
          action="Clear assessments"
          onClick={() => setClearScope('assessments')}
        />
        <DataControl
          icon={<Target />}
          title="Followed subjects"
          copy="Remove all subjects from your learning preferences."
          action="Clear subjects"
          onClick={() => setClearScope('subjects')}
        />
        <DataControl
          danger
          icon={<Trash2 />}
          title="All learning data"
          copy="Clear progress, course certificates, assessments, and followed subjects together."
          action="Clear all data"
          onClick={() => setClearScope('all')}
        />
      </div>
    </ProfileSection>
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
