# Quiz History & Topic Performance

Implemented on `feature/quiz-history-skill-performance` from `main` at `abe38120f00a2a0c8d15d8b5ed2685420aafbf9b`. Date: 16 October 2026.

## Decisions confirmed before implementation

The user explicitly confirmed the complete Q&A proposal before production edits:

- Keep the Profile assessment summary and add `/learning/assessments`, linked from Profile and My Learning.
- Show every attempt with pagination, quiz/course title when available, score, date/time and topic breakdown.
- Use **Topic Performance** and the existing `Tag` taxonomy.
- Use all-time simple averages, latest score, best score and attempt count. Profile uses the same all-time analytics; its recent-attempt list remains limited to 12.
- Keep strength at a displayed average of at least 70%; lower averages are development areas. Profile retains its top three per group. There is no pass/fail rule.
- Trend compares the latest three valid topic scores with the preceding three. At least six scores are required; changes of at least +5/-5 percentage points mean improving/declining, otherwise stable.
- Preserve Recommendation's existing algorithm. Defer filters and question-level attempt details.
- Clear the authenticated user's `QUIZ_RESULT` notifications when clearing assessments or all learning data.

Ponytail full was loaded before the audit and used to reuse `QuizAttempt`, avoid new dependencies/collections and remove Profile's duplicate aggregation and per-attempt quiz lookup. UI/UX Pro Max was loaded for the new page; the existing CodeNest design system and components took precedence over generic style suggestions. Ponytail Review was loaded for self-review.

Git CLI fetch could not authenticate. The connected GitHub tool verified that remote `main` had the exact local SHA and that the feature branch did not exist before the local branch was created. No reset or overwrite of an existing feature branch was used.

## API

### `GET /me/quiz-history?page=1&limit=10`

Uses `JwtAuthGuard` and `CurrentUser`. There is no client-supplied user identifier.

- `page`: integer 1–1,000,000, default 1.
- `limit`: integer 1–50, default 10.
- Invalid and unknown query fields return 400.
- Newest first: `{ createdAt: -1, _id: -1 }`.
- Returns `{ items, page, total, pageCount }`, following the notifications pagination convention.

Each item contains:

```json
{
  "id": "attempt-id",
  "quiz": { "id": "quiz-id", "title": "Quiz title" },
  "course": { "id": "course-id", "title": "Course title" },
  "score": 80,
  "tagScores": [
    {
      "tag": { "_id": "tag-id", "name": "JavaScript", "slug": "javascript" },
      "score": 75
    }
  ],
  "createdAt": "2026-10-16T08:00:00.000Z"
}
```

`course` is null when absent/deleted. A missing quiz uses the title `Assessment`; a missing legacy quiz ID can be null. An invalid legacy overall score is null. A missing date is omitted and shown as unavailable. The endpoint retains attempts for unpublished/deleted quizzes, skips missing/inactive tags, and uses current names for renamed entities. It does not return answers, answer keys, question documents or private tutor/course fields.

### `GET /me/assessment-performance`

Returns:

```text
assessmentSummary
  attemptCount
  averageScore: number | null
  topicPerformance[]
    tag: { _id, name, slug }
    averageScore
    latestScore
    bestScore
    attemptCount
    trend: IMPROVING | STABLE | DECLINING | INSUFFICIENT_DATA
  strengths[]
  developmentAreas[]
```

Overall average uses valid overall attempt scores; each topic average uses that topic's valid stored `tagScores`. These two calculations are independent. Valid scores are finite numbers in 0–100; zero is retained. Missing values, strings, NaN and out-of-range values are skipped rather than converted to zero. `attemptCount` counts stored attempts, including legacy attempts without valid scores; topic counts include valid evidence for that topic only. With no valid overall scores, `averageScore` is null.

Average scores are rounded once for display/classification, preserving the previous Profile convention. Trend compares unrounded window averages. The strength threshold has one canonical definition in `assessment/utils/assessment-analytics.ts`. Equal topic averages are ordered by tag ID; equal attempt timestamps are ordered by attempt ID.

## Storage and performance

`QuizAttempt` remains the source of truth. There are no new collections, snapshot fields or persisted aggregate lists. The only schema change is a compound index:

```text
{ studentId: 1, createdAt: -1, _id: -1 }
```

Migration `012-quiz-history` creates it through the existing migration registry. Run `pnpm migrate` as part of the normal deployment process after review. Migration/seed verification for this task used only a disposable loopback database, not the user's development/production database.

History queries are bounded and use projected batch reads for quizzes/courses/tags, avoiding N+1 queries. All-time analytics streams only score/tag-score evidence through a Mongo cursor. Memory retains one accumulator and at most six recent scores per active topic, rather than an unbounded array of attempts. The cursor is closed on completion/failure. Analytics still scans a user's evidence on each request; it does not silently truncate the all-time window or introduce a cache that could survive privacy deletion.

## Profile, Recommendation and privacy

`ProfileOverviewService` delegates history and metrics to `AssessmentAnalyticsService`. Profile's existing shape and sections remain, with all-time topic averages and the original recent-history limit/top-three signals. Suggested-subject explanations now correctly say “assessment average” instead of “recent assessment average”.

Recommendation keeps its existing latest-40 query and latest-five relevant-attempt calculation, 45/30/15/10 weights and optional explanation behavior. Its different evidence window is intentional; it is not replaced with the all-time topic average.

`DELETE /me/learning-data/assessments` and the `all` scope remove the user's attempts and only their `QUIZ_RESULT` notifications. Other users' records, other notification types, enrolments and public contributions are preserved. Errors propagate rather than claiming success. This extends the existing nontransactional clear workflow; it does not introduce a new transaction requirement.

After successful clear, the web app resets history, performance, Profile, Recommendation, notifications and unread-count caches. Resetting removes old evidence instead of briefly reusing invalidated cached recommendations. Failed deletes leave the cache intact. Quiz submission refreshes history/performance/Profile/Recommendation and links to the new page. Personal history/performance/Profile query keys include the user identity; existing authentication cache clearing remains in effect.

## Validation

Baseline `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` all passed before implementation.

Final evidence is stored in ignored `test-results/quiz-history/`:

| Check                                   | Result                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`                             | Pass                                                                                                                         |
| `pnpm typecheck`                        | Pass                                                                                                                         |
| `pnpm test`                             | API: 480 tests; web: 103 tests                                                                                               |
| Architecture snapshots                  | 23 pass; only the two new routes and the history index change the existing golden contracts                                  |
| `pnpm build`                            | API and web pass                                                                                                             |
| Existing Playwright/axe suite           | 20 pass; four intentional authenticated-mobile skips; no missing-credential skips                                            |
| Actual REST/Mongo/browser feature smoke | Empty → submit → first history → 13 attempts/multiple topics → pagination → clear → empty                                    |
| New-page accessibility                  | Zero axe violations at 1280×900, 393×851, 375×812 and 851×393, including reduced motion                                      |
| Cursor/index smoke                      | 1,000 attempts; compound index selected for ordered owner history; observed local query time recorded in `smoke-result.json` |

New API coverage includes 16 analytics tests, 19 HTTP cases, an index migration test, two privacy-clear tests and one notification ownership test. Nine new RTL cases cover loading/empty/data/error/retry, topic metrics/signals, pagination, identity isolation, submit refresh and successful/failed privacy clear. Existing auth/Profile fixtures and Nest wiring tests were updated for the shared service.

The real HTTP fixtures use the actual JWT guard and ValidationPipe. Disposable Mongo/browser checks additionally verified all-time results beyond 12 attempts, 1,000-attempt ownership isolation, current tag names, inactive/unknown tags, deleted-quiz fallback, zero scores, disabled accounts and Recommendation's neutral assessment gap after clear. These checks are automated browser tests plus visual screenshot review, not a claim of human UAT or live-provider acceptance.

## Manual browser scenarios

Use disposable student data, as clear removes learning evidence permanently.

1. Sign in as a student with no attempts. Open My Learning → Quiz history. Both history and topic evidence show empty states and a quiz action.
2. Complete a published quiz. Use “View your quiz history”. The new attempt, score, date/time and available topic scores appear.
3. Repeat quizzes, including at least six attempts for one topic. Verify latest/best/count and average over **all** attempts, including older pages. Verify the 3-versus-3 trend. Navigate Previous/Next.
4. Complete quizzes in different topics. Verify strengths/development areas and the same averages in Profile. A topic with one result shows insufficient trend data.
5. In Profile → Account & privacy, select Clear assessments and confirm. Reopen history: attempts/topics/signals are empty. Quiz result notifications disappear; unrelated notifications remain. Recommendation no longer uses deleted assessment evidence.
6. Sign out and sign in as another student. The previous student's records must not appear. Check keyboard controls and a narrow mobile viewport.

## Self-review and limits

Self-review traced schema → submission → history/analytics → Profile/Recommendation → UI cache → privacy clear. It checked projections/ownership, stable ordering, input validation, malformed legacy references/scores, batch reads, cursor cleanup, module wiring and the full diff. A cache issue found during review was fixed by resetting Profile/Recommendation on clear. No unrelated scoring algorithm, provider integration, dependency or taxonomy was changed.

- Quiz/title/course/question/feedback snapshots were never stored by the existing model. History shows current names or a fallback and never regrades old attempts from changed questions. Exact historical question-level detail remains deferred.
- Missing/inactive tags are omitted from metrics, preserving existing behavior; their raw evidence is not deleted until the user clears assessments.
- Page-based pagination can shift when a new attempt is inserted between requests. The ID tiebreaker makes ordering deterministic for unchanged data.
- All-time analytics is an O(n) scan per user with bounded memory. The local 1,000-attempt check is evidence for the project workload, not a production capacity claim.
- Clear operations retain the existing nontransactional behavior. If a database operation fails, the API reports failure and the user can retry. Concurrent new submissions can create new evidence.
- The four authenticated mobile E2E skips are pre-existing; the new feature was separately exercised at mobile widths and landscape.
- Live Gemini/Stripe/R2/Google/SMTP were disabled in the isolated environment. This deterministic feature requires none of them; their existing integrations were not reaccepted in this task.

The deterministic summary plus paginated recent/history evidence is ready to be consumed as structured assessment input by a future AI Learning Roadmap. It does not implement AI/RAG, infer mastery or claim confidence beyond the observed score/count/trend. The PR is intended for review and must remain unmerged until review finishes.

## Changed files

Created:

- `apps/api/src/assessment/assessment-analytics.spec.ts`
- `apps/api/src/assessment/assessment-history.http.spec.ts`
- `apps/api/src/assessment/dto/assessment-history.dto.ts`
- `apps/api/src/assessment/services/assessment-analytics.service.ts`
- `apps/api/src/assessment/utils/assessment-analytics.ts`
- `apps/api/src/database/migrations/012-quiz-history.ts`
- `apps/api/src/database/migrations/012-quiz-history.spec.ts`
- `apps/web/src/features/assessment/AssessmentHistoryPage.tsx`
- `apps/web/src/features/assessment/AssessmentHistoryPage.spec.tsx`
- `docs/QUIZ-HISTORY-PERFORMANCE.md`

Updated:

- Assessment controller/module/schema and database migration registry.
- Auth module/Profile overview service, auth clear behavior and four affected auth test fixtures.
- Notification cleanup service and ownership tests; result-notification frontend destination.
- Frontend routes/models/styles, My Learning/Profile links, submit refresh and privacy cache handling.
- Nest provider wiring test and the two affected architecture snapshot contracts.

PR recommendation: review the intentional switch from recent-12 to all-time Profile averages, the privacy deletion extension and migration 012; keep the PR unmerged until that review is complete.
