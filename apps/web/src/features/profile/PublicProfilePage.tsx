import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  CircleUserRound,
  GraduationCap,
  LibraryBig,
  ShieldCheck,
  UserRoundCheck,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api';
import { Page } from '../../components/layout/AppShell';
import { Alert, Loading } from '../../components/ui/Feedback';
import type { Course } from '../../types/models';
import { errorText } from '../../utils/format';
import {
  Avatar,
  ContributionSection,
  type ContributionSummary,
} from './ProfileSections';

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
