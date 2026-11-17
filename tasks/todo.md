# Todo: access policy for hidden and revoked courses

Details are in tasks/plan.md.

## Phase 1: Consistency
- [x] Task 1: learning progress follows the shared access rule
- [x] Task 2: hide revoked courses from /enrolments
- [x] Checkpoint 1: tests pass, commit, push (0c68d18, pushed)

## Phase 2: Admin revoke workflow
- [x] Task 3: allow hide on a hidden course (escalate to revoke)
- [x] Task 4: admin UI for revoking learner access
- [x] Checkpoint 2: tests pass, commit, push (5f037ce, 3d94c57, pushed)

## Phase 3: Verify and clean up
- [x] Task 5: run test:course-security on a real MongoDB replica set (passed 2026-11-17/18 on a local MongoDB 8.2 replica set, via test:integration)
- [ ] Task 6: review existing hidden courses (manual, admin, real database)
- [x] Task 7: write docs/COURSE-VISIBILITY-POLICY.md (tutor unpublish, deletion)
- [ ] Final checkpoint: full test suites, push, ask about a PR
