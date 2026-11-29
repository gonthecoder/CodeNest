import {
  Award,
  CheckCircle2,
  CircleUserRound,
  GraduationCap,
  Mail,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  UserRoundCheck,
} from 'lucide-react';
import { type Dispatch, type FormEvent, type SetStateAction } from 'react';
import type { User } from '../../auth';
import { Alert } from '../../components/ui/Feedback';
import type { Tag } from '../../types/models';
import { OverallAssessmentStatus } from '../assessment/ComprehensiveAssessmentCard';
import type { ClearLearningScope } from './learning-data';
import {
  DataControl,
  ProfileSection,
  type ProfileOverview,
} from './ProfileSections';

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

export function SubjectsSection({
  tags,
  tagsLoading,
  tagsError,
  tagsFetching,
  refetchTags,
  followed,
  setFollowed,
  suggestedSubjects,
  saving,
  saveSubjects,
}: {
  tags: Tag[];
  tagsLoading: boolean;
  tagsError: Error | null;
  tagsFetching: boolean;
  refetchTags: () => void;
  followed: string[];
  setFollowed: Dispatch<SetStateAction<string[]>>;
  suggestedSubjects?: ProfileOverview['suggestedSubjects'];
  saving: boolean;
  saveSubjects: () => void;
}) {
  return (
    <ProfileSection
      id="interests"
      eyebrow="Learning preferences"
      title="Subjects you follow"
      icon={<Target />}
    >
      <p className="section-intro">
        Follow subjects to shape course recommendations. These signals remain
        guidance, not evidence of mastery.
      </p>
      {tagsLoading && <p role="status">Loading subjects…</p>}
      {tagsError && (
        <>
          <Alert>
            Subjects could not be loaded. Your saved interests have not changed.
          </Alert>
          <button
            className="button secondary small"
            type="button"
            disabled={tagsFetching}
            onClick={refetchTags}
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
      {suggestedSubjects?.length ? (
        <div className="suggested-subjects">
          <h3>
            <Sparkles /> Suggested subjects
          </h3>
          <div>
            {suggestedSubjects.map((tag) => (
              <button
                key={tag._id}
                type="button"
                disabled={followed.includes(tag._id)}
                onClick={() => setFollowed((current) => [...current, tag._id])}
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
  );
}
