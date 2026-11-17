# Course visibility and learner access policy

Status: partly implemented. This document records the policy and the decisions that are still open.

## Access rule (implemented)

One rule decides whether a person can learn from a course. It lives in `EnrolmentService.hasCourseAccess` (`apps/api/src/courses/services/enrolment.service.ts`):

- The course owner always has access.
- A course with `accessRevoked: true` is closed to everyone else, including enrolled learners.
- Otherwise an enrolment is enough, whatever the course status (published, hidden, pending review).

The same intent is applied as a database filter (`accessRevoked: { $ne: true }`) in learning progress, certificate issuance and the enrolments list.

## Policy by situation

| Situation | Enrolled learners | Status in code |
|---|---|---|
| Tutor unpublishes their own course | Keep access | Not implemented: there is no tutor unpublish action |
| Admin hides a course for review | Keep access | Implemented: Hide without revoke |
| Admin removes a course for abuse or security | Lose access | Implemented: Hide with `revokeAccess`, or Revoke learner access on a hidden course |
| Tutor edits a published course | Keep access during re-review | Implemented: status goes to pending review, access is unchanged |
| Course is deleted | Decided by the deletion policy below | Not implemented: there is no delete action |

Public catalogue, detail and tutor profile pages only show `published` courses. Revoked courses are also hidden from the learner's own enrolments list.

## Open decisions

1. **Tutor unpublish.** Add a tutor action that hides their own course while keeping learner access? It needs a status or flag that tells an admin hide from a tutor hide, and rules for who may republish.
2. **Deleting a course.** Archive (keep data, close to new learners) or permanent delete? Permanent delete would have to decide what happens to enrolments, paid orders, certificates and stored videos.
3. **Refunds.** Should revoking access for a paid course trigger a refund, a credit or nothing? Who decides?
4. **Certificates.** A certificate already issued stays valid? Can one still be issued while a course is hidden (today it can, unless revoked)?
5. **Telling learners.** Should enrolled learners be notified when their access is revoked? Today only the tutor is notified.
6. **Lifting a revocation.** The API lets an admin hide the course again without `revokeAccess` to lift it, but the admin screen only offers revoking. Add a restore button?
7. **Reviews and ratings.** Learners of a hidden course cannot post a student review, because review posting only accepts published courses. Intended?

## Where to change things

- Access rule: `EnrolmentService.hasCourseAccess`, `LearningService.learningCourse`.
- Admin actions: `AdminCoursesService.moderate` and `CourseManagement.tsx`.
- Learner-facing lists: `EnrolmentService.listEnrolments`, `LearningProgressService.listMyLearningProgress`.
- End-to-end check: `pnpm --filter @codenest/api test:course-security` (see `docs/TESTING.md`).
