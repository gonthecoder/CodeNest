import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  BookOpenCheck,
  Camera,
  GraduationCap,
  LibraryBig,
  Mail,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  Target,
  UserRoundCheck,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api';
import { useAuth, type User } from '../../auth';
import { Page } from '../../components/layout/AppShell';
import {
  Alert,
  EmptyState,
  Loading,
  Toast,
} from '../../components/ui/Feedback';
import { Modal } from '../../components/ui/Modal';
import { ProgressBar } from '../../components/ui/ProgressBar';
import type { Tag } from '../../types/models';
import { errorText } from '../../utils/format';
import {
  LEARNING_DATA_CLEARS,
  refreshLearningGuidance,
  resetClearedLearningData,
  type ClearLearningScope,
} from './learning-data';
import { ProfileAvatarRemoval } from './ProfileAvatarRemoval';
import {
  AcademicProfileSection,
  AccountSection,
  AssessmentSection,
  Avatar,
  ContributionSection,
  ProfileSection,
  ProfileStats,
  type ProfileOverview,
} from './ProfileSections';

const clearCopy: Record<ClearLearningScope, { title: string; body: string }> = {
  progress: {
    title: 'Reset course progress?',
    body: 'Lesson progress, watch history, your learning goal, chat history, and personalized roadmap will be removed. Your course enrolments will remain active.',
  },
  assessments: {
    title: 'Clear assessment history?',
    body: 'Your quiz and comprehensive assessment attempts, provisional achievements, skill estimate evidence, assessment notifications, learning goal, chat history, and personalized roadmap will be removed.',
  },
  subjects: {
    title: 'Clear followed subjects?',
    body: 'All followed subjects, your learning goal, chat history, and personalized roadmap will be removed from your learning preferences.',
  },
  all: {
    title: 'Clear all learning data?',
    body: 'Course progress, assessment history, provisional achievements, assessment notifications, followed subjects, your learning goal, chat history, and personalized roadmap will be removed. Your course certificates will be permanently deleted. Enrolments and public contributions will remain.',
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
      if (updated.skillLevel !== user.skillLevel)
        await refreshLearningGuidance(queryClient, user.id);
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
        refreshLearningGuidance(queryClient, user.id),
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
      const current = await resetClearedLearningData(
        queryClient,
        ownerId,
        clearScope,
        result.sessionCurrent,
      );
      if (!current) return;
      if (LEARNING_DATA_CLEARS[clearScope].subjects) setFollowed([]);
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

                <AcademicProfileSection
                  user={user}
                  saving={saving}
                  saveAcademicProfile={saveAcademicProfile}
                />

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

                <AccountSection user={user} setClearScope={setClearScope} />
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
