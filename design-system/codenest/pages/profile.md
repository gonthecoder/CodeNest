# Profile page override

The profile is an academic record and account-management hub, not a social feed.

## Structure

- Use a navy institutional masthead for identity, role, verification, and avatar controls.
- Follow with four evidence-based summary metrics: enrolments, completed lessons, average progress, and followed subjects.
- Desktop uses a sticky section index with content sections; mobile uses the same semantic order in a single column.
- Keep academic profile, interests, assessments, contributions, and account/privacy as separate sections with local actions.
- Every active student and admin account receives a public profile link; approved tutors use the same route with faculty-specific content.

## Public member profiles

- Public: display name, role, avatar, biography, institution, field of study, expertise, and public community contributions.
- Approved tutors additionally show their published courses.
- Private: email, enrolments, lesson progress, assessment attempts, learning preferences, and account controls.
- Pending or rejected tutor profiles remain unavailable until approval; deactivated accounts are never public.
- Author names in questions, answers, and comments link to the shared `/users/:id` public profile route.

## Interaction and safety

- Avatar accepts JPEG, PNG, or WebP up to 5 MB and uses the configured private Cloudflare R2 bucket.
- Destructive learning-data actions require an accessible confirmation dialog.
- Resetting course progress must preserve enrolments.
- Do not use streaks, leaderboards, or decorative achievements; assessment data is formative evidence only.
- Use visible labels, 44px controls, keyboard-accessible anchors, live success/error feedback, and reduced-motion support.
