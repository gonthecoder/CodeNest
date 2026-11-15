import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  BookOpenCheck,
  Building2,
  Camera,
  CheckCircle2,
  CircleUserRound,
  FileText,
  GraduationCap,
  LibraryBig,
  Mail,
  MessageSquareText,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  UserRoundCheck,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api';
import { useAuth, type ClearLearningScope, type User } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import {
  Alert,
  EmptyState,
  Loading,
  Toast,
} from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type {
  AssessmentTag,
  Course,
  QuizHistoryAttempt,
  Tag,
} from '../../types/models';
import { errorText } from '../../utils/format';
import { ProfileAvatarRemoval } from './ProfileAvatarRemoval';

type Study = {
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

type TopicScore = { tag: AssessmentTag; score: number };
type Contribution = {
  type: 'question' | 'answer';
  id: string;
  questionId: string;
  title: string;
  excerpt: string;
  createdAt?: string;
};
type ContributionSummary = {
  questionCount: number;
  answerCount: number;
  acceptedAnswers: number;
  recent: Contribution[];
};
type ProfileOverview = {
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

const clearCopy: Record<ClearLearningScope, { title: string; body: string }> = {
  progress: {
    title: 'Reset course progress?',
    body: 'Lesson progress, watch history, your learning goal, chat history, and personalized roadmap will be removed. Your course enrolments will remain active.',
  },
  assessments: {
    title: 'Clear assessment history?',
    body: 'Your quiz attempts, topic-level assessment evidence, quiz result notifications, learning goal, chat history, and personalized roadmap will be removed.',
  },
  subjects: {
    title: 'Clear followed subjects?',
    body: 'All followed subjects, your learning goal, chat history, and personalized roadmap will be removed from your learning preferences.',
  },
  all: {
    title: 'Clear all learning data?',
    body: 'Course progress, assessment history, quiz result notifications, followed subjects, your learning goal, chat history, and personalized roadmap will be removed. Enrolments and public contributions will remain.',
  },
};

export function ProfilePage() {
  const { user, token, setSession, updateProfile, clearLearningData } =
    useAuth();
  const queryClient = useQueryClient();
  const avatarInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [followed, setFollowed] = useState<string[]>(user?.followedTags || []);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removingAvatar, setRemovingAvatar] = useState(false);
  const [clearScope, setClearScope] = useState<ClearLearningScope | null>(null);
  const [clearError, setClearError] = useState('');
  const [clearing, setClearing] = useState(false);

  useEffect(() => setFollowed(user?.followedTags || []), [user?.followedTags]);
  useEffect(() => setClearError(''), [clearScope]);

  const {
    data: tags = [],
    isLoading: tagsLoading,
    error: tagsError,
    isFetching: tagsFetching,
    refetch: refetchTags,
  } = useQuery({
    queryKey: ['tags'],
    queryFn: () => request<Tag[]>('/tags'),
  });
  const {
    data: overview,
    isLoading,
    error: overviewError,
    isFetching: overviewFetching,
    refetch: refetchOverview,
  } = useQuery({
    queryKey: ['profile-overview', user?.id],
    queryFn: () => request<ProfileOverview>('/me/overview', token),
    enabled: Boolean(token),
  });

  const showSuccess = (text: string) => {
    setMessage(text);
    setError('');
  };

  const saveAcademicProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || saving) return;
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const updated = await updateProfile({
        displayName: data.get('displayName'),
        skillLevel: data.get('skillLevel'),
        shortBio: data.get('shortBio'),
        institution: data.get('institution'),
        fieldOfStudy: data.get('fieldOfStudy'),
        areasOfExpertise: String(data.get('areasOfExpertise') || '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      });
      if (!updated) return;
      if (updated.skillLevel !== user.skillLevel) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ['recommendations', user.id],
          }),
          queryClient.invalidateQueries({
            queryKey: ['learning-roadmap', user.id],
          }),
          queryClient.invalidateQueries({
            queryKey: ['learning-chat', user.id],
          }),
        ]);
      }
      showSuccess('Academic profile updated.');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  };

  const saveSubjects = async () => {
    if (!user || tagsLoading || tagsError) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const updated = await request<User>('/me', token, {
        method: 'PATCH',
        body: JSON.stringify({ followedTagIds: followed }),
      });
      setSession(token || '', updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['profile-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
        queryClient.invalidateQueries({ queryKey: ['learning-roadmap'] }),
        queryClient.invalidateQueries({ queryKey: ['learning-chat'] }),
      ]);
      showSuccess('Learning interests updated.');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !user || uploading || removingAvatar) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Avatar images must be 5 MB or smaller.');
      return;
    }
    setUploading(true);
    setError('');
    setMessage('');
    try {
      const upload = await request<{ uploadUrl: string; uploadId: string }>(
        '/me/avatar/upload-url',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type,
            sizeBytes: file.size,
          }),
        },
      );
      const response = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!response.ok) throw new Error('The image could not be uploaded.');
      const updated = await request<User>('/me/avatar/confirm', token, {
        method: 'POST',
        body: JSON.stringify({ uploadId: upload.uploadId }),
      });
      setSession(token || '', updated);
      showSuccess('Profile image updated.');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setUploading(false);
    }
  };

  const clearData = async () => {
    if (!clearScope || !user) return;
    const ownerId = user.id;
    setClearing(true);
    setMessage('');
    setError('');
    setClearError('');
    try {
      const result = await clearLearningData(clearScope);
      if (!result) return;
      if (clearScope === 'assessments' || clearScope === 'all') {
        const estimates = queryClient.resetQueries({
          queryKey: ['skill-estimates', ownerId],
        });
        if (!result.sessionCurrent()) return;
        await Promise.all([
          estimates,
          queryClient.resetQueries({ queryKey: ['quiz-history'] }),
          queryClient.resetQueries({ queryKey: ['assessment-performance'] }),
          queryClient.resetQueries({ queryKey: ['notifications'] }),
          queryClient.resetQueries({ queryKey: ['notification-count'] }),
        ]);
      }
      if (!result.sessionCurrent()) return;
      if (clearScope === 'subjects' || clearScope === 'all') {
        setFollowed([]);
      }
      await Promise.all([
        queryClient.resetQueries({ queryKey: ['profile-overview'] }),
        queryClient.resetQueries({ queryKey: ['learning-context'] }),
        queryClient.resetQueries({ queryKey: ['learning-chat'] }),
        queryClient.resetQueries({ queryKey: ['learning-roadmap'] }),
        ...(clearScope === 'progress' || clearScope === 'all'
          ? [
              queryClient.resetQueries({ queryKey: ['learning-progress'] }),
              queryClient.resetQueries({ queryKey: ['course-progress'] }),
            ]
          : []),
        queryClient.invalidateQueries({ queryKey: ['enrolments'] }),
        queryClient.invalidateQueries({ queryKey: ['tutor-analytics'] }),
        queryClient.resetQueries({ queryKey: ['recommendations'] }),
      ]);
      if (!result.sessionCurrent()) return;
      setClearScope(null);
      showSuccess(result.message);
    } catch (caught) {
      setClearError(errorText(caught));
    } finally {
      setClearing(false);
    }
  };

  return (
    <Page>
      <div className="profile-page">
        <header className="profile-masthead">
          <Avatar
            name={user?.displayName || 'CodeNest member'}
            url={user?.avatarUrl}
            size="large"
          />
          <div className="profile-identity">
            <p className="eyebrow">Academic profile</p>
            <h1>{user?.displayName}</h1>
            <p>
              {user?.shortBio ||
                'Add a short biography to introduce your academic interests.'}
            </p>
            <div className="profile-badges" aria-label="Account status">
              <span>
                <GraduationCap /> {user?.role}
              </span>
              <span>
                <Mail />{' '}
                {user?.emailVerified
                  ? 'Email verified'
                  : 'Verification pending'}
              </span>
              {user?.role === 'tutor' && (
                <span>
                  <UserRoundCheck /> Tutor {user.tutorApproval}
                </span>
              )}
            </div>
          </div>
          <div className="profile-masthead-actions">
            <input
              ref={avatarInput}
              className="visually-hidden"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-hidden="true"
              tabIndex={-1}
              onChange={uploadAvatar}
            />
            <button
              className="button secondary"
              type="button"
              disabled={uploading || removingAvatar}
              onClick={() => avatarInput.current?.click()}
            >
              <Camera size={17} aria-hidden="true" />
              {uploading ? 'Uploading…' : 'Change photo'}
            </button>
            <ProfileAvatarRemoval
              uploading={uploading}
              removing={removingAvatar}
              onRemovingChange={setRemovingAvatar}
            />
            {user &&
              (user.role !== 'tutor' || user.tutorApproval === 'approved') && (
                <Link className="button ghost" to={`/users/${user.id}`}>
                  View public profile <ArrowRight size={16} />
                </Link>
              )}
          </div>
        </header>

        <Toast
          message={message}
          tone="success"
          onDismiss={() => setMessage('')}
        />
        <Toast message={error} tone="error" onDismiss={() => setError('')} />
        {overviewError && (
          <div className="profile-feedback">
            <Alert>
              Your learning overview could not be loaded.{' '}
              {errorText(overviewError)}
            </Alert>
            <button
              className="button secondary small"
              type="button"
              disabled={overviewFetching}
              onClick={() => void refetchOverview()}
            >
              {overviewFetching ? 'Retrying…' : 'Retry learning overview'}
            </button>
          </div>
        )}

        {isLoading ? (
          <Loading />
        ) : (
          <>
            {!overviewError && <ProfileStats overview={overview} />}
            <div className="profile-layout">
              <aside className="profile-section-nav">
                <strong>Profile sections</strong>
                <nav aria-label="Profile sections">
                  {!overviewError && (
                    <a href="#overview">
                      <LibraryBig /> Overview
                    </a>
                  )}
                  <a href="#academic-profile">
                    <GraduationCap /> Academic profile
                  </a>
                  <a href="#interests">
                    <Target /> Learning interests
                  </a>
                  {!overviewError && (
                    <a href="#assessments">
                      <Award /> Assessments
                    </a>
                  )}
                  {!overviewError && (
                    <a href="#contributions">
                      <MessageSquareText /> Contributions
                    </a>
                  )}
                  <a href="#account">
                    <ShieldCheck /> Account & privacy
                  </a>
                </nav>
              </aside>

              <div className="profile-sections">
                {!overviewError && (
                  <ProfileSection
                    id="overview"
                    eyebrow="Current studies"
                    title="Continue your academic work"
                    icon={<BookOpenCheck />}
                  >
                    {overview?.currentStudies.length ? (
                      <div className="profile-study-list">
                        {overview.currentStudies.slice(0, 4).map((study) => (
                          <article
                            key={study.id}
                            className="profile-study-card"
                          >
                            <div>
                              <span className="level-pill">
                                {study.course.difficulty}
                              </span>
                              <h3>{study.course.title}</h3>
                              <p>{study.course.summary}</p>
                              {study.course.tutor && (
                                <small>
                                  Led by {study.course.tutor.displayName}
                                </small>
                              )}
                            </div>
                            <ProgressBar
                              value={study.progressPercent}
                              label={`${study.completedLessons} of ${study.lessonCount} lessons complete`}
                            />
                            <Link
                              className="button small"
                              to={`/courses/${study.course.id}/learn`}
                            >
                              Continue course <ArrowRight size={15} />
                            </Link>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <EmptyState
                        icon={<BookOpenCheck />}
                        title="No current studies"
                        action={
                          <Link className="button" to="/courses">
                            Explore the catalogue
                          </Link>
                        }
                      >
                        Enrol in a course to begin building your learning
                        record.
                      </EmptyState>
                    )}
                  </ProfileSection>
                )}

                <ProfileSection
                  id="academic-profile"
                  eyebrow="Academic identity"
                  title={
                    user?.role === 'tutor'
                      ? 'Tutor biography'
                      : 'Personal academic profile'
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
                          Up to 600 characters. Public on your member profile;
                          tutor profiles require approval.
                        </small>
                      </label>
                      <label className="profile-form-wide">
                        Areas of expertise or focus
                        <input
                          name="areasOfExpertise"
                          defaultValue={(user?.areasOfExpertise || []).join(
                            ', ',
                          )}
                          placeholder="e.g. Web accessibility, TypeScript, distributed systems"
                        />
                        <small>Separate up to 12 areas with commas.</small>
                      </label>
                    </div>
                    <div>
                      <strong>Assessed skill level: Not assessed yet</strong>
                      <p className="section-intro">
                        Your assessed skill levels will appear here when skill
                        assessments become available.
                      </p>
                    </div>
                    <button className="button" disabled={saving}>
                      {saving ? 'Saving…' : 'Save academic profile'}
                    </button>
                  </form>
                </ProfileSection>

                <ProfileSection
                  id="interests"
                  eyebrow="Learning preferences"
                  title="Subjects you follow"
                  icon={<Target />}
                >
                  <p className="section-intro">
                    Follow subjects to shape course recommendations. These
                    signals remain guidance, not evidence of mastery.
                  </p>
                  {tagsLoading && <p role="status">Loading subjects…</p>}
                  {tagsError && (
                    <>
                      <Alert>
                        Subjects could not be loaded. Your saved interests have
                        not changed.
                      </Alert>
                      <button
                        className="button secondary small"
                        type="button"
                        disabled={tagsFetching}
                        onClick={() => void refetchTags()}
                      >
                        {tagsFetching ? 'Retrying…' : 'Retry subjects'}
                      </button>
                    </>
                  )}
                  <div className="profile-interest-list">
                    {tags.map((tag) => (
                      <label
                        key={tag._id}
                        className={
                          followed.includes(tag._id)
                            ? 'profile-interest selected'
                            : 'profile-interest'
                        }
                      >
                        <input
                          type="checkbox"
                          checked={followed.includes(tag._id)}
                          onChange={() =>
                            setFollowed((current) =>
                              current.includes(tag._id)
                                ? current.filter((id) => id !== tag._id)
                                : [...current, tag._id],
                            )
                          }
                        />
                        <span>
                          <strong>{tag.name}</strong>
                          <small>{tag.description}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                  {overview?.suggestedSubjects.length ? (
                    <div className="suggested-subjects">
                      <h3>
                        <Sparkles /> Suggested subjects
                      </h3>
                      <div>
                        {overview.suggestedSubjects.map((tag) => (
                          <button
                            key={tag._id}
                            type="button"
                            disabled={followed.includes(tag._id)}
                            onClick={() =>
                              setFollowed((current) => [...current, tag._id])
                            }
                          >
                            <strong>{tag.name}</strong>
                            <small>{tag.reason}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <button
                    className="button"
                    type="button"
                    disabled={saving || tagsLoading || Boolean(tagsError)}
                    onClick={saveSubjects}
                  >
                    {saving ? 'Saving…' : 'Save learning interests'}
                  </button>
                </ProfileSection>

                {!overviewError && <AssessmentSection overview={overview} />}
                {!overviewError && (
                  <ContributionSection
                    contributions={overview?.contributions}
                  />
                )}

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
                        <strong>
                          {user?.emailVerified ? 'Verified' : 'Pending'}
                        </strong>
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
                      <strong>
                        Your private learning record remains private.
                      </strong>
                      <p>
                        Your name, role, photo, biography, institution, field of
                        study, expertise, and community contributions are
                        public. Email, enrolments, progress, assessment history,
                        and learning interests remain private. Approved tutors
                        also show their published courses; tutor profiles remain
                        unavailable until approval.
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
                      copy="Clear progress, assessments, and followed subjects together."
                      action="Clear all data"
                      onClick={() => setClearScope('all')}
                    />
                  </div>
                </ProfileSection>
              </div>
            </div>
          </>
        )}
      </div>
      <Modal
        open={Boolean(clearScope)}
        title={clearScope ? clearCopy[clearScope].title : 'Clear learning data'}
        onClose={() => !clearing && setClearScope(null)}
      >
        <div className="modal-form">
          <p>{clearScope ? clearCopy[clearScope].body : ''}</p>
          {clearError && <Alert>{clearError}</Alert>}
          <div className="action-row">
            <button
              className="button secondary"
              type="button"
              disabled={clearing}
              onClick={() => setClearScope(null)}
            >
              Cancel
            </button>
            <button
              className="button danger"
              type="button"
              disabled={clearing}
              onClick={clearData}
            >
              {clearing ? 'Clearing…' : 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>
    </Page>
  );
}

function ProfileStats({ overview }: { overview?: ProfileOverview }) {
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

function ProfileSection({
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

function AssessmentSection({ overview }: { overview?: ProfileOverview }) {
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

function SignalList({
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

function ContributionSection({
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

function DataControl({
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

function Avatar({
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

type PublicUserProfile = {
  id: string;
  displayName: string;
  role: 'student' | 'tutor' | 'admin';
  tutorApproval?: string;
  shortBio: string;
  institution: string;
  fieldOfStudy: string;
  areasOfExpertise: string[];
  avatarUrl?: string;
  courses: Course[];
  contributions: ContributionSummary;
};

const publicRoleCopy = {
  student: {
    eyebrow: 'CodeNest learner profile',
    badge: 'Learner',
    fallbackBio: 'This learner has not added a biography yet.',
  },
  tutor: {
    eyebrow: 'CodeNest faculty profile',
    badge: 'Approved tutor',
    fallbackBio: 'This tutor has not added a biography yet.',
  },
  admin: {
    eyebrow: 'CodeNest administration profile',
    badge: 'Platform administrator',
    fallbackBio: 'This administrator has not added a biography yet.',
  },
} satisfies Record<PublicUserProfile['role'], Record<string, string>>;

export function PublicProfilePage() {
  const { id = '' } = useParams();
  const {
    data: profile,
    isLoading,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['public-profile', id],
    queryFn: () => request<PublicUserProfile>(`/users/${id}`),
    enabled: Boolean(id),
  });
  if (isLoading)
    return (
      <Page>
        <Loading />
      </Page>
    );
  if (error || !profile)
    return (
      <Page>
        <Alert>{errorText(error)}</Alert>
        <button
          className="button secondary"
          type="button"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          {isFetching ? 'Retrying…' : 'Try again'}
        </button>
      </Page>
    );
  const roleCopy = publicRoleCopy[profile.role];
  const RoleIcon =
    profile.role === 'tutor'
      ? UserRoundCheck
      : profile.role === 'admin'
        ? ShieldCheck
        : CircleUserRound;
  return (
    <Page>
      <div className="public-tutor-page">
        <header className="tutor-public-masthead">
          <Avatar
            name={profile.displayName}
            url={profile.avatarUrl}
            size="large"
          />
          <div>
            <p className="eyebrow">{roleCopy.eyebrow}</p>
            <h1>{profile.displayName}</h1>
            <p>{profile.shortBio || roleCopy.fallbackBio}</p>
            <div className="profile-badges">
              <span>
                <RoleIcon /> {roleCopy.badge}
              </span>
              {profile.institution && (
                <span>
                  <Building2 /> {profile.institution}
                </span>
              )}
              {profile.fieldOfStudy && (
                <span>
                  <GraduationCap /> {profile.fieldOfStudy}
                </span>
              )}
            </div>
          </div>
        </header>

        <div className="tutor-public-grid">
          <div className="tutor-public-content">
            {profile.role === 'tutor' && (
              <section className="profile-section">
                <header>
                  <span>
                    <LibraryBig />
                  </span>
                  <div>
                    <p className="eyebrow">Teaching</p>
                    <h2>Published courses</h2>
                  </div>
                </header>
                {profile.courses.length ? (
                  <div className="tutor-course-list">
                    {profile.courses.map((course) => (
                      <Link
                        key={course._id}
                        className="tutor-course-card"
                        to={`/courses/${course._id}`}
                      >
                        <div>
                          <span className="level-pill">
                            {course.difficulty}
                          </span>
                          <h3>{course.title}</h3>
                          <p>{course.summary}</p>
                        </div>
                        <ArrowRight />
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="muted">No published courses yet.</p>
                )}
              </section>
            )}
            <ContributionSection contributions={profile.contributions} />
          </div>
          <aside className="tutor-academic-record">
            <p className="eyebrow">Public academic profile</p>
            <h2>Areas of expertise</h2>
            {profile.areasOfExpertise.length ? (
              <div className="expertise-list">
                {profile.areasOfExpertise.map((area) => (
                  <span key={area}>{area}</span>
                ))}
              </div>
            ) : (
              <p className="muted">No areas of expertise listed.</p>
            )}
            <dl>
              {profile.institution && (
                <>
                  <dt>Institution</dt>
                  <dd>{profile.institution}</dd>
                </>
              )}
              {profile.fieldOfStudy && (
                <>
                  <dt>Field of study</dt>
                  <dd>{profile.fieldOfStudy}</dd>
                </>
              )}
              <dt>Community questions</dt>
              <dd>{profile.contributions.questionCount}</dd>
              <dt>Community answers</dt>
              <dd>{profile.contributions.answerCount}</dd>
              <dt>Accepted answers</dt>
              <dd>{profile.contributions.acceptedAnswers}</dd>
            </dl>
          </aside>
        </div>
      </div>
    </Page>
  );
}

export const TutorPublicPage = PublicProfilePage;

const formatDate = (value?: string) =>
  value
    ? new Intl.DateTimeFormat('en', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date(value))
    : 'Date unavailable';
