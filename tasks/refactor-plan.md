# Plan: Refactor chất lượng code CodeNest

Nguồn: thermo-nuclear code quality review ngày 2026-11-17. Danh sách task dạng checklist nằm ở `tasks/refactor-todo.md`.
File này **tách riêng** khỏi `tasks/plan.md` và `tasks/todo.md`, vì hai file đó vẫn còn checkpoint chưa xong của đợt access policy.

## Mục tiêu
Giữ nguyên hành vi. Mỗi khái niệm nghiệp vụ chỉ có **một nơi sở hữu**: vòng đời khóa học, quy tắc truy cập, xóa dữ liệu học tập, cache key, giới hạn upload. Ngoài ra, xóa boilerplate để không file nào vượt 1k dòng.

## Điều kiện trước khi bắt đầu
- Hoàn thành và merge plan access policy (`tasks/todo.md`) trước. Refactor đụng đúng các file đó (`learning-progress.service.ts`, `enrolment.service.ts`, `admin-courses.service.ts`, `CourseManagement.tsx`).
- Làm trên nhánh mới cắt từ `main` sau khi merge, ví dụ `refactor/code-quality`. Mỗi phase là một commit hoặc PR riêng.

## Quyết định kiến trúc
- **Không đổi hành vi, không đổi API response.** Thông báo lỗi giữ nguyên chữ, vì spec đang so khớp từng câu.
- **Không đổi schema Mongo.** `architecture/architecture-contracts.spec.ts` chụp lại toàn bộ schema path và index, nên spec này phải pass mà không cần sửa. Các field `createdAt`/`updatedAt` chỉ được khai báo ở tầng TypeScript, không thêm `@Prop`.
- **Domain logic nằm trong hàm thuần** (`courses/domain/*.ts`). Service chỉ lo đọc/ghi DB và điều phối.
- **Notification là best-effort ngay tại service**, caller không phải tự bắt lỗi.
- **Frontend dùng `useMutation` của react-query**, không tự quản lý cờ busy/error/message bằng tay.
- **Package contracts chỉ chứa type và constant**, không có runtime và không có bước build riêng (xem câu hỏi mở 2).

## Lệnh kiểm tra dùng chung
- API: `pnpm --filter @codenest/api test -- <thư mục>` và `pnpm --filter @codenest/api typecheck`
- Web: `pnpm --filter @codenest/web test -- <file>` và `pnpm --filter @codenest/web typecheck`
- E2E: `pnpm test:e2e` (cần API, web và DB chạy local)

---

## Phase 1: Lưới an toàn và nền tảng (rủi ro thấp)

### Task 1: Chạy được toàn bộ integration test  [S]
**Vấn đề:** chỉ `public-course-security.integration.ts` có script. Ba file `tutor-analytics`, `courses.payment-transaction` và `student-reviews` (tổng khoảng 1.6k dòng) không ai chạy, mà đó lại là lưới an toàn tốt nhất cho payment và analytics.
**Việc:** thêm script `test:integration` chạy lần lượt cả 4 file. Sửa những gì đã hỏng do rot, nếu có.
**Acceptance:**
- [ ] `pnpm --filter @codenest/api test:integration` chạy cả 4 file và pass trên MongoDB replica set local.
- [ ] `test:course-security` vẫn còn (alias), để không phá tài liệu cũ.
**Files:** `apps/api/package.json`, các `*.integration.ts` nếu cần sửa. **Phụ thuộc:** không.

### Task 2: Gom kiểm tra duplicate key  [XS, cơ học]
**Việc:** tạo `common/utils/mongo-errors.ts` với hàm `isDuplicateKeyError(error, field?)`, rồi thay 7 chỗ đang tự kiểm tra `11000`: `admin-tags`, `auth`, `community`, `course-payment` (có kèm `keyPattern`), `course-student-reviews`, `learning-progress`, `notifications`.
**Acceptance:**
- [ ] `grep -rn 11000 apps/api/src --include=*.ts` chỉ còn trong helper (không tính spec, integration và migration).
- [ ] Toàn bộ spec API pass.
**Files:** helper mới và 7 service. **Phụ thuộc:** không.

### Task 3: Type Mongoose rõ ràng, bỏ `as unknown as`  [S]
**Việc:**
- Thêm `createdAt?: Date; updatedAt?: Date` (chỉ ở TS) vào các class schema có `timestamps: true`.
- Export type `CourseDoc` (Course kèm `_id`) một lần, rồi thay 14 chỗ đang viết lại intersection `Course & { _id: Types.ObjectId }`.
- Dùng `populate<{ courseId: CourseDoc | null }>()` trong `enrolment.service.ts`, `learning-progress.service.ts` và `profile-overview.service.ts`.
**Acceptance:**
- [ ] Không còn `as unknown as` trong `courses/services` và `auth/services`.
- [ ] `architecture-contracts.spec.ts` pass mà không sửa spec.
- [ ] `typecheck` sạch.
**Files:** khoảng 5 schema và 3 service. **Phụ thuộc:** không.

### Task 4: Đổi tên file `courses.service.ts` thành `learning.service.ts`  [XS]
**Việc:** tên file phải khớp class `LearningService`. Cập nhật các import.
**Acceptance:** `typecheck` sạch; `module-wiring.spec.ts` pass. **Phụ thuộc:** không.

### Task 5: Notification best-effort tại service  [S]
**Vấn đề:** 15 caller tự bọc `.catch(() => logger.warn)`, riêng `LearningService.update/publish` thì không. Hậu quả là course đã save rồi nhưng API vẫn trả 500 nếu notification lỗi.
**Việc:**
- `createNotification` và `createManyNotifications` tự bắt lỗi, log `notification.delivery.failed type=…` và trả `null`/`[]`.
- Xóa các wrapper catch ở caller, kể cả try/catch trong `enrolFree`.
**Acceptance:**
- [ ] Spec mới: `update()` và `publish()` trả về course đã save khi notification throw.
- [ ] `notifications.*.spec.ts` pass. Spec nào đang kỳ vọng service throw thì đổi sang kỳ vọng log.
- [ ] Không còn `.catch(() =>` quanh lời gọi notification.
**Files:** `notifications.service.ts`, `admin-courses.service.ts`, `enrolment.service.ts`, `learning.service.ts`, `auth.service.ts`, các spec liên quan. **Phụ thuộc:** Task 2 (dùng helper duplicate key).
**Kết quả thực tế (2026-11-17):**
- Thực ra chỉ có 5 wrapper bắt lỗi notification (admin x2, auth, community, enrolment), không phải 15. Các `.catch(() =>` còn lại là dọn storage.
- Ba hàm tra người nhận (`activeAdminIds`, `courseEnrolleeIds`, `recipientsFollowingTags`) cũng thành best-effort, vì chúng chỉ phục vụ notification. `storeNotifications` vẫn throw, vì nó chạy trong transaction.
- Đổi hành vi có chủ đích: IPN SePay giờ trả 200 dù notification lỗi. Trước đây IPN trả 500, nên SePay gửi lại và notification được thử lại; giờ notification lỗi thì mất.
- Spec: `notifications.delivery.spec.ts` chuyển sang kỳ vọng "log và trả rỗng", thêm case cho hàm tra người nhận. Ba spec ở caller chỉ kiểm tra lớp catch cũ nên đã bỏ (admin x1, community x2). Spec enrolment-access được giữ, mock đổi sang resolve `null`.
- Tiêu chí "spec mới cho `update()`/`publish()` khi notification throw" không viết được ở tầng caller với mock nữa, vì service không còn throw. Đảm bảo này giờ nằm ở delivery spec.

### Checkpoint 1
- [ ] `pnpm --filter @codenest/api test`, `typecheck` và `test:integration` đều pass.
- [ ] Commit theo từng task.

---

## Phase 2: Vòng đời khóa học có một chủ

### Task 6: `COURSE_STATUSES` là nguồn duy nhất  [XS]
**Việc:** trong `courses/types/course-status.ts`, khai báo `export const COURSE_STATUSES = [...] as const` và để `CourseStatus` suy ra từ mảng đó. Schema dùng `enum: COURSE_STATUSES`.
**Acceptance:** `architecture-contracts.spec.ts` pass (enum giữ nguyên thứ tự). **Phụ thuộc:** không.

### Task 7: Bảng chuyển trạng thái `course-lifecycle.ts`  [M]
**Việc:**
- Tạo `courses/domain/course-lifecycle.ts`: bảng `{ submit, approve, reject, hide } → { from, to, error }` và hàm `applyTransition(course, action, { adminId?, note?, revokeAccess? })`. Hàm này lo reset các field review, set `publishedAt` và `accessRevoked`.
- Dùng hàm đó trong `LearningService.update` (khi tutor sửa khóa đã published), `LearningService.publish` và `AdminCoursesService.moderate`.
- Xóa `assertTransition`, ternary lồng nhau và hai khối reset copy-paste.
- Sửa luôn `notifyApproval`, hiện nhận cùng một document hai lần.
**Acceptance:**
- [ ] `admin.courses.spec.ts`, `admin.moderation.spec.ts` và `courses.review.spec.ts` pass mà không sửa kỳ vọng. Thông báo lỗi giữ nguyên.
- [ ] Spec đơn vị cho bảng chuyển trạng thái: mỗi hành động thử mọi status nguồn.
- [ ] Chỉ còn `course-lifecycle.ts` gán giá trị cho `course.status`: `grep -rn "\.status = '" apps/api/src/courses apps/api/src/admin` không ra chỗ nào khác.
**Files:** file domain mới kèm spec, `learning.service.ts`, `admin-courses.service.ts`. **Phụ thuộc:** Task 4, Task 6.

### Task 8: Quy tắc truy cập là hàm thuần  [S]
**Việc:**
- Tạo `courses/domain/course-access.ts` với hai quy tắc đặt tên rõ:
  - `canViewCourse(course, userId, enrolled)`: chủ khóa, hoặc học viên đã enrol và khóa chưa bị thu hồi.
  - `canTrackProgress(course, enrolled)`: đã enrol và chưa bị thu hồi. Chủ khóa không được; đây là hành vi hiện tại.
- `hasCourseAccess` và `accessibleCourse` gọi hai hàm này, rồi xóa comment "Same rule".
**Acceptance:**
- [ ] `courses.enrolment-access.spec.ts`, `learning-progress.rbac.spec.ts` và `test:integration` pass.
- [ ] Spec đơn vị cho cả hai quy tắc.
**Files:** file domain mới kèm spec, `enrolment.service.ts`, `learning-progress.service.ts`. **Phụ thuộc:** không.
**Kết quả thực tế (2026-11-17): không tách hàm thuần.** Hai quy tắc khác nhau có chủ đích, mỗi quy tắc chỉ 3–4 dòng. Spec đang ghim việc `hasCourseAccess` không query enrolment khi người gọi là chủ khóa, còn `accessibleCourse` cần phân biệt 404 (bị thu hồi) với 403 (chưa enrol). Một hàm trả boolean sẽ làm mất cả hai điều đó. Vì vậy chỉ thay comment "Same rule" sai bằng comment đúng ở cả hai nơi. Chủ khóa bị 403 ở API tiến độ là cố ý: đó là chế độ preview, web không gọi API này khi `preview: true` (`LearnCoursePage.tsx:54`).

### Checkpoint 2
- [ ] Toàn bộ spec API, `test:integration` và e2e `roles-and-learning` pass.
- [ ] Review với người làm trước khi sang Phase 3.

---

## Phase 3: Tách `AuthService` (851 dòng, 17 dependency)

### Task 9: `ProfileService`  [M]
**Việc:**
- Chuyển `profile`, `updateProfile`, `publicUserProfile`, `publicTutorProfile` và `signedAvatarUrl` sang `auth/services/profile.service.ts`.
- `ProfileController` gọi thẳng `ProfileOverviewService`, bỏ wrapper `profileOverview`.
- `UserProfileController` và `TutorProfileController` inject `ProfileService`.
**Acceptance:**
- [ ] `auth.profile.spec.ts`, `auth.profile-overview.spec.ts`, `learning-context.http.spec.ts` và `module-wiring.spec.ts` pass. Chỉ được sửa phần setup provider trong spec.
- [ ] `AuthService` không còn inject `Course` hay `Tag`.
**Files:** service mới, `auth.service.ts`, 3 controller, `auth.module.ts`. **Phụ thuộc:** Checkpoint 1.

### Task 10: Gom avatar vào `AvatarService`  [S]
**Việc:** chuyển `avatarUploadUrl` và `confirmAvatar` sang `AvatarService`. `AvatarService` inject `ProfileService` thay vì `AuthService`. Route giữ nguyên.
**Acceptance:**
- [ ] `avatar.service.spec.ts` và `auth.profile.spec.ts` pass.
- [ ] Không còn vòng phụ thuộc AvatarService → AuthService.
**Files:** `avatar.service.ts`, `auth.service.ts`, `profile.controller.ts`, `avatar.controller.ts`. **Phụ thuộc:** Task 9.

### Task 11: `LearningDataService` và bảng scope  [S]
**Việc:**
- Chuyển `clearLearningData` sang `auth/services/learning-data.service.ts`.
- Thay các chuỗi `scope === 'x' || scope === 'all'` bằng một bảng `CLEAR_SCOPES: Record<Scope, Domain[]>`.
- Controller dùng `ParseEnumPipe` cho `:scope` và bỏ phần kiểm tra bằng mảng trong service.
**Acceptance:**
- [ ] Spec hiện có cho clear-data pass. Scope sai trả 400 như trước; kiểm tra lại chữ của thông báo lỗi.
- [ ] Mọi thao tác xóa vẫn chạy trong một transaction.
**Files:** service mới, `auth.service.ts`, `profile.controller.ts`, `auth.module.ts`. **Phụ thuộc:** Task 9.

### Task 12: `GoogleAuthService`  [S]
**Việc:** chuyển `googleStart`, `googleCallback`, `resolveGoogleUser`, `assertGoogleAccountAllowed` và `redirectGoogleError` sang `GoogleAuthService`. `AuthService` vẫn giữ `createSession` cho cả hai service dùng chung.
**Acceptance:**
- [ ] `auth.security.spec.ts` pass.
- [ ] `auth.service.ts` dưới 400 dòng và inject tối đa 8 dependency.
**Files:** service mới, `auth.service.ts`, `auth.controller.ts`, `auth.module.ts`. **Phụ thuộc:** Task 11.

**Kết quả thực tế Phase 3 (2026-11-17):**
- `auth.service.ts` giảm từ 851 xuống 363 dòng, và từ 17 dependency xuống 6. Bốn service mới: `ProfileService`, `LearningDataService` và `GoogleAuthService` (cả ba trong `auth/services/`), cùng `AvatarService` (đã gom đủ 3 thao tác avatar). `toPublicUser` nằm ở `auth/public-user.ts`; `authCookieOptions` là hàm export dùng chung với Google.
- Task 11: vẫn giữ một dòng kiểm tra scope trong service, cùng thông báo lỗi cũ, thay vì dùng `ParseEnumPipe`. Lý do: pipe đổi thông báo lỗi, và cần một object enum giả chỉ để dựng nó.
- Thân các method được chép nguyên văn từ file cũ. Spec chỉ phải sửa fixture và chỗ gọi method, không sửa kỳ vọng nào.

### Checkpoint 3
- [ ] Toàn bộ spec API pass, `module-wiring.spec.ts` pass.
- [ ] E2E `student-journey` (đăng ký, đăng nhập, profile) pass.

---

## Phase 4: Frontend dùng react-query đúng cách và tách 3 file vượt 1k dòng

### Task 13: Factory `queryKeys.ts`  [M, cơ học]
**Việc:**
- Tạo `web/src/queryKeys.ts` với key có dạng `[domain, userId?, ...]`.
- Thay hơn 60 chỗ đang viết literal.
- Thống nhất các key đang lệch nhau, ví dụ `['learning-progress']` và `['learning-progress', user?.id]`, hay `['recommendations', id]` và `['recommendations']`.
**Acceptance:**
- [ ] `grep -rn "queryKey: \['" apps/web/src --include=*.tsx` chỉ còn trong `queryKeys.ts`.
- [ ] Vitest và e2e pass.
**Files:** nhiều file nhưng chỉ đổi cơ học. **Phụ thuộc:** không.

### Task 14: `invalidateLearnerData` theo bảng scope  [S]
**Việc:** tạo hàm `invalidateLearnerData(qc, userId, scope)` dùng bảng `scope → keys`, rồi thay khối `Promise.all` dài trong `ProfilePage.clearData`, `saveSubjects` và `saveAcademicProfile`.
**Acceptance:** `ProfilePage.spec.tsx` pass; spec mới kiểm tra đúng key bị reset cho từng scope. **Phụ thuộc:** Task 13.

### Task 15: `useNotice` và chuyển `CourseWorkspace` sang `useMutation`, rồi tách file  [M]
**Việc:**
- Tạo hook `useNotice` (message và error).
- Đổi 4 handler của `CourseEditor` sang `useMutation`.
- Tách `CurriculumEditor.tsx` và `LessonMediaControl.tsx`.
**Acceptance:**
- [ ] `CourseWorkspace.spec.tsx` pass.
- [ ] Không file nào trong `studio/components` vượt 600 dòng.
- [ ] Không còn cờ `busy` dạng string.
**Phụ thuộc:** Task 13.

### Task 16: `ProfilePage`: `useMutation` và tách file  [M]
**Việc:**
- Đổi các handler sang `useMutation`.
- Tách `AcademicProfileForm`, `SubjectsSection`, `AvatarControl` (gộp với `ProfileAvatarRemoval`) và `DataControl`.
- Chuyển `PublicProfilePage` sang file riêng.
**Acceptance:**
- [ ] `ProfilePage.spec.tsx` và `ProfileAvatarRemoval.spec.tsx` pass.
- [ ] `ProfilePage.tsx` dưới 400 dòng.
**Phụ thuộc:** Task 14, Task 15 (dùng `useNotice`).

### Task 17: `QuestionDetailPage`: bỏ `action()` tự viết  [M]
**Việc:**
- Thay `action()` cùng ref-lock bằng `useMutation`.
- Tách khối answer, comment và report/removal modal thành component riêng.
**Acceptance:**
- [ ] `QuestionDetailPage.spec.tsx` pass.
- [ ] File dưới 600 dòng.
- [ ] Vẫn chặn được double-submit (spec kiểm tra).
**Phụ thuộc:** Task 15.

### Task 18: Đưa `CheckoutSuccessPage` ra khỏi `AuthPages`  [XS]
**Việc:** chuyển sang `features/courses/CheckoutSuccessPage.tsx` và cập nhật route trong `App.tsx`.
**Acceptance:** `AuthPages.spec.tsx` pass; nếu có spec checkout thì chuyển theo. **Phụ thuộc:** không.

**Kết quả thực tế Phase 4 (2026-11-17):**
- **Task 13 không làm riêng.** Cache đã được xóa mỗi khi đổi phiên (`auth.tsx`), nên không có rò cache giữa các tài khoản. Những key "lệch nhau" thực ra là invalidate theo prefix, vẫn đúng. Đổi hơn 120 chỗ sang factory chỉ tạo diff lớn mà không thay đổi hành vi. Phần có giá trị (logic invalidate dữ liệu học tập) đã được gom vào `features/profile/learning-data.ts` ở Task 14.
- **Task 14:** `LEARNING_DATA_CLEARS` (khớp với bảng `CLEARS` ở API) dùng chung cho `auth.tsx` và `ProfilePage`. `refreshLearningGuidance` invalidate theo user id, vì spec ghim việc không đụng cache của user khác.
- **Task 15–17: chỉ tách file, không chuyển sang `useMutation`.** Cờ `busy` (một hành động mỗi lúc) và `action()` (chặn gửi hai lần) đều là thiết kế hợp lý. Đổi sang nhiều `useMutation` sẽ phải phối hợp thêm mà không gọn hơn. `CourseEditor` có helper `run()` thay cho 3 khối try/catch copy-paste. Không gộp avatar control với `ProfileAvatarRemoval`.
- **Kích thước file:** `CourseWorkspace` 1135 → 548, `ProfilePage` 1266 → 564 (plan đặt mục tiêu 400, chưa đạt), `QuestionDetailPage` 1120 → 519, `AuthPages` 868 → 716.

### Checkpoint 4
- [ ] Vitest, typecheck và toàn bộ e2e pass.
- [ ] Không file `.tsx` nào vượt 1000 dòng.
- [ ] Thêm rule `max-lines` mức `warn`, ngưỡng 600 (bỏ dòng trống và comment, không áp dụng cho spec) vào `apps/web/eslint.config.js`. `AuthPages` (868) và `AdminPage` (614) chưa nằm trong plan nên sẽ còn cảnh báo; để đó, tách sau nếu muốn.

---

## Phase 5: Learning assistant

### Task 19: Characterization test cho `send()`  [S, bắt buộc trước Task 20]
**Vấn đề:** chưa có spec nào phủ từng nhánh của `send()`.
**Việc:** viết spec cho đủ các nhánh: OUT_OF_SCOPE, đề xuất goal mới, goal trùng, ROADMAP khi chưa có goal (GOAL_REQUIRED), fallback do provider lỗi, ROADMAP không có source (NO_MATCH), câu trả lời AI, ROADMAP tạo proposal, fallback do Zod hoặc INVALID_AI_RESPONSE, CONTEXT_CHANGED, và `store.release` khi có lỗi.
**Acceptance:** 11 case pass trên code hiện tại. **Phụ thuộc:** không.

### Task 20: Tách `send()` thành các handler theo intent  [M]
**Việc:**
- Mỗi intent là một hàm trả `{ reply, changes }`, dispatch qua bảng theo intent.
- `propose()` gọi thẳng handler ROADMAP. Bỏ cờ `forceRoadmap` và câu chat giả.
- Dùng một `Map` source theo `courseId` thay cho các `.find(...)!`.
- `send()` chỉ còn điều phối: begin, chạy handler, kiểm tra fingerprint, finish, release.
**Acceptance:**
- [ ] Spec của Task 19 và `learning-recommendations.spec.ts` pass mà không sửa.
- [ ] `send()` dưới 60 dòng.
- [ ] Không còn non-null assertion `!` trong file.
**Phụ thuộc:** Task 19.

### Checkpoint 5
- [ ] Spec API pass.
- [ ] Nếu có Ollama local: `pnpm rag:phase5:integration`.

---

## Phase 6: Contract chung giữa api và web

### Task 21: `packages/contracts`  [M]
**Việc:** tạo package chỉ chứa type và constant: `COURSE_STATUSES`, giới hạn upload (5 MB avatar, 200 MB video, danh sách mime), và type `ProfileOverview`. API dùng cho DTO; web dùng cho validate và label. Xóa bản khai báo trùng ở hai phía.
**Acceptance:**
- [ ] `pnpm build` và `pnpm dev` chạy được cho cả hai app trên máy local.
- [ ] `grep "1024 \* 1024"` không còn trong `features/`.
**Phụ thuộc:** Task 6, câu hỏi mở 2.

**Kết quả thực tế Task 21 (2026-11-18): không làm.** API build ra CommonJS và chạy bằng `node dist/main`, nên package dùng chung phải có JS khi chạy. Một package chỉ có nguồn TS sẽ không chạy được trên Node 20. Còn nếu kéo nguồn đó vào `tsc` của API thì thư mục output bị đổi thành `dist/apps/api/...`. Cách duy nhất chạy được là một package build ra cả hai định dạng: CJS cho Nest và Jest, ESM cho Vite (kèm cấu hình pre-bundle). Như vậy phải thêm một bước build và thứ tự build giữa các package, chỉ để dùng chung khoảng 5 hằng số. Cả 5 hằng số đó server đều đã validate, nên nếu hai bên lệch nhau thì người dùng chỉ thấy thông báo lỗi kém rõ hơn. Nên làm lại khi web bắt đầu dùng chung kiểu response với API (ví dụ `ProfileOverview`).

### Checkpoint cuối
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm build`, `test:integration` và e2e đều pass.
- [ ] Chạy thử thủ công trên local: đăng nhập, mở khóa học, học một bài, vào trang profile.

---

## Làm song song
Sau Checkpoint 1, bốn nhánh này không sửa chung file nào, nên chạy song song được: **Phase 2** (`courses/`, `admin/`), **Phase 3** (`auth/`), **Phase 4** (`apps/web`) và **Phase 5** (`learning-roadmap/`). Chỗ duy nhất các phase cùng đụng là `auth.service.ts`, và Task 5 đã sửa nó xong ở Phase 1. Phase 6 làm sau cùng, khi các phase trên đã merge.

## Rủi ro
| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Đổi thông báo lỗi làm vỡ spec hoặc UI đang so khớp chuỗi | Trung bình | Giữ nguyên chữ; spec cũ không được sửa phần kỳ vọng |
| Thống nhất query key làm một màn hình không refetch | Trung bình | Task 13 chạy toàn bộ e2e; key giữ prefix cũ để invalidate theo prefix vẫn khớp |
| Notification best-effort che mất lỗi thật | Thấp | Log có cấu trúc `notification.delivery.failed` |
| Package contracts làm hỏng `nest build` (`rootDir`) hoặc `vite build` | Trung bình | Làm cuối; thử `pnpm build` trên nhánh riêng trước |
| Refactor đụng file của plan access policy đang dở | Cao | Merge plan đó trước, rồi cắt nhánh mới |
| Integration test cũ đã rot, sửa tốn thời gian | Trung bình | Timebox Task 1; file nào quá hỏng thì ghi lại và để sau |

## Câu hỏi mở
1. ~~Tutor chủ khóa bị 403 ở API tiến độ có cố ý không?~~ Đã chốt là cố ý (chế độ preview), xem Task 8.
2. ~~Package contracts được tiêu thụ thế nào?~~ Dự án chỉ chạy local, không deploy, nên dùng `tsconfig paths` (import thẳng nguồn TS). Chỉ cần kiểm tra `pnpm dev` và `pnpm build` chạy được.
3. ~~Có đặt ngưỡng cứng không?~~ Đã chốt: rule `max-lines` mức `warn`, ngưỡng 600, chỉ cho web, bật ở Checkpoint 4 (không bật trước đó vì 5 file hiện vượt ngưỡng).
