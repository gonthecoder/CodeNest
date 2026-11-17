# Báo cáo refactor chất lượng code CodeNest

Ngày hoàn thành: 2026-11-18. Nhánh `refactor/code-quality`, cắt từ `feature/skill-level-progression`, đã push lên `origin`.
Kế hoạch chi tiết: [tasks/refactor-plan.md](../tasks/refactor-plan.md). Checklist: [tasks/refactor-todo.md](../tasks/refactor-todo.md).

## Tóm tắt

Đợt refactor đi theo một nguyên tắc: **mỗi khái niệm nghiệp vụ chỉ có một nơi sở hữu, và hành vi giữ nguyên**. Kết quả:

- **Không file nào vượt 1000 dòng.** Ba trang web hơn 1100 dòng đều đã xuống khoảng 520–565 dòng. `AuthService` giảm từ 851 xuống 363 dòng, và từ 17 dependency xuống 6.
- **Vòng đời khóa học** (gửi duyệt, duyệt, từ chối, ẩn) giờ chỉ đổi trạng thái tại một file, theo một bảng chuyển trạng thái.
- **Notification là best-effort ngay tại service.** Nhờ đó đã sửa lỗi API trả 500 sau khi khóa học đã được lưu.
- **`send()` của learning assistant** (190 dòng, `try` lồng nhau, 7 nhánh `if`, cờ `forceRoadmap`) đã được tách thành các handler theo intent. Trước khi sửa, mình viết 21 test chụp lại hành vi cũ.
- **Integration test trên MongoDB thật** (4 bộ, khoảng 1.6k dòng) giờ chạy được bằng một lệnh.
- **Đã kiểm chứng:** typecheck, lint và build pass toàn repo; **940 test API** (trước là 900) và **270 test web** đều pass; 4 integration test pass trên replica set local.

## Các commit

| Commit | Phase | Nội dung |
|---|---|---|
| `729f32f` | 1 | Helper dùng chung, type Mongoose, `test:integration`, notification best-effort |
| `0450dcc` | | Thêm các file plan trong `tasks/` |
| `ae4ff72` | 2 | Vòng đời khóa học có một nơi sở hữu |
| `a17ddc8` | 3 | Tách `AuthService` theo trách nhiệm |
| `6c12476` | 4 | Tách các trang web lớn, dùng chung quy tắc cache dữ liệu học tập |
| `adf1264` | 5 | Tách lượt chat của learning assistant theo intent |

Tổng cộng 78 file thay đổi. Số dòng thêm lớn hơn số dòng xóa vì code được chuyển sang file mới, và có thêm khoảng 60 test mới.

## Kích thước file

| File | Trước | Sau |
|---|---:|---:|
| `web/.../profile/ProfilePage.tsx` | 1293 | 564 |
| `web/.../studio/components/CourseWorkspace.tsx` | 1135 | 548 |
| `web/.../community/QuestionDetailPage.tsx` | 1120 | 519 |
| `api/.../auth/auth.service.ts` | 851 | 363 |
| `web/.../auth/AuthPages.tsx` | 868 | 716 |
| `api/.../admin/admin-courses.service.ts` | 264 | 216 |
| `api/.../learning-roadmap/learning-assistant.service.ts` | 583 | 681 |

`learning-assistant.service.ts` dài thêm vì mỗi intent giờ là một method có tên riêng, nhưng `send()` chỉ còn khoảng 8 dòng, điều phối chung nằm trong `turn()`. Web hiện có rule ESLint `max-lines` mức cảnh báo, ngưỡng 600; chỉ còn `AuthPages` vượt ngưỡng này.

## Từng phase

### Phase 1: Lưới an toàn và nền tảng

- **`test:integration`** ([apps/api/scripts/integration.mjs](../apps/api/scripts/integration.mjs)): chạy cả 4 check trên MongoDB thật (bảo mật khóa học công khai, giao dịch thanh toán, đánh giá học viên, thống kê tutor). Chỉ cần đặt một biến `INTEGRATION_TEST_MONGODB_URI`. Lớp bảo vệ riêng của từng check (chỉ chấp nhận database tạm) được giữ nguyên. Cách chạy, kể cả không cần Docker, có trong [docs/TESTING.md](TESTING.md).
- **`isDuplicateKeyError`** thay cho 7 bản kiểm tra mã lỗi `11000` viết tay.
- **Type Mongoose:** các schema có `createdAt`/`updatedAt` (chỉ ở tầng TypeScript), có type `CourseRecord` dùng chung, và `populate` có type. Nhờ đó đã bỏ hết các chỗ ép kiểu `as unknown as` trong service courses và auth.
- **Đổi tên** `courses.service.ts` thành `learning.service.ts` cho khớp tên class.
- **Notification best-effort:** `createNotification`, `createManyNotifications` và các hàm tra người nhận giờ tự ghi log khi lỗi thay vì throw. `storeNotifications` vẫn throw, vì nó chạy trong transaction. Đã xóa 5 wrapper `catch` ở caller.

### Phase 2: Vòng đời khóa học

- **`COURSE_STATUSES`** là danh sách trạng thái duy nhất. Type, enum trong schema và filter của admin đều lấy từ đó.
- **[course-lifecycle.ts](../apps/api/src/courses/domain/course-lifecycle.ts):** gồm bảng `approve`/`reject`/`hide` (được áp dụng từ trạng thái nào, chuyển sang trạng thái nào, thông báo lỗi), `applyModeration()` và `submitForReview()`. Nhờ đó đã xóa `assertTransition`, ternary lồng nhau và hai khối reset copy-paste. Spec mới thử mọi hành động với mọi trạng thái.

### Phase 3: Tách `AuthService`

`AuthService` giờ chỉ lo đăng nhập, xác thực email, đặt lại mật khẩu và refresh session. Phần còn lại tách ra:

- `GoogleAuthService`: Google OAuth.
- `ProfileService`: profile của mình và profile công khai.
- `AvatarService`: gom đủ 3 thao tác avatar.
- `LearningDataService`: xóa dữ liệu học tập, dùng bảng `CLEARS` theo scope.

Thân các method được chép nguyên văn. Spec chỉ phải sửa fixture.

### Phase 4: Frontend

- **`CourseWorkspace`** tách thành `course-draft.ts`, `CreateCourseForm`, `CourseDetailsSection` và `LessonEditor`. Thêm một helper `run()` thay cho 3 khối try/catch copy-paste.
- **`ProfilePage`** tách thành `ProfileSections` và `PublicProfilePage`.
- **`QuestionDetailPage`** tách thành `QuestionThread` và `QuestionDetailControls`.
- **`CheckoutSuccessPage`** chuyển từ `features/auth` sang `features/courses`.
- **[learning-data.ts](../apps/web/src/features/profile/learning-data.ts):** bảng scope khớp với API, cùng logic reset cache. `auth.tsx` và `ProfilePage` dùng chung file này.

### Phase 5: Learning assistant

- **Viết test trước khi sửa:** 21 test chụp lại hành vi của mọi nhánh trong `send()` và `propose()` trên code cũ.
- **Tách theo intent:** `send()` và `propose()` dùng chung `turn()`. Hàm `decide()` chuyển sang `goalProposal()`, `advice()` hoặc `roadmap()`.
- **Đã bỏ** cờ `forceRoadmap`, câu chat giả và các `find(...)!`.

### Phase 6: Package contracts — quyết định không làm

API build ra CommonJS và chạy bằng `node dist/main`, nên package dùng chung phải có JS khi chạy. Cách duy nhất chạy được là một package build ra cả hai định dạng (CJS cho Nest và Jest, ESM cho Vite), kèm thêm bước build và thứ tự build giữa các package. Tất cả chỉ để dùng chung khoảng 5 hằng số, mà server vốn đã validate cả 5. Nên làm lại khi web bắt đầu dùng chung kiểu response với API.

## Những chỗ làm khác plan

| Task | Plan | Thực tế | Lý do |
|---|---|---|---|
| 8 | Tách `canViewCourse`/`canTrackProgress` | Chỉ sửa comment sai | Hai quy tắc khác nhau có chủ đích. Spec ghim việc chủ khóa không tốn query enrolment. API tiến độ cần phân biệt 404 với 403. |
| 11 | Dùng `ParseEnumPipe` | Giữ một dòng kiểm tra scope trong service | Pipe đổi thông báo lỗi và cần một object enum giả. |
| 13 | Factory `queryKeys` | Gộp vào Task 14 | Cache đã được xóa mỗi khi đổi phiên. Những key "lệch nhau" thực ra là invalidate theo prefix, vẫn đúng. |
| 15–17 | Chuyển sang `useMutation` | Chỉ tách file | Cờ `busy` (một hành động mỗi lúc) và `action()` (chặn gửi hai lần) là thiết kế hợp lý. |
| 16 | `ProfilePage` dưới 400 dòng | 564 dòng | Phần còn lại gắn chặt với state của trang. |
| 21 | Package contracts | Không làm | Xem Phase 6. |

## Thay đổi hành vi có chủ đích

1. **Lỗi notification không còn làm hỏng thao tác chính.** Ví dụ `LearningService.update/publish` và tạo quiz không còn trả 500 sau khi đã lưu dữ liệu.
2. **IPN SePay trả 200 dù notification lỗi.** Trước đây IPN trả 500, nên SePay gửi lại và notification được thử lại. Giờ notification lỗi thì mất; payment và enrolment không bị ảnh hưởng.
3. **Học viên được AI chọn một khóa không có trong danh sách nguồn:** giờ trả lời theo đường dự phòng thay vì lỗi `TypeError`. `compose()` vốn đã chặn trường hợp này, nên thực tế không xảy ra.

## Đính chính so với bản review ban đầu

- Chỉ có **5** wrapper bắt lỗi notification, không phải 15.
- Integration test không bị bỏ quên hoàn toàn: đã có tài liệu chạy tay, chỉ thiếu npm script.
- `updateProfile`/`clearLearningData` nằm trong auth context là hợp lý, vì chúng cần cơ chế bảo vệ theo phiên.
- Các query key không thật sự "lệch" (xem Task 13 ở trên).

## Kiểm chứng

| Hạng mục | Kết quả |
|---|---|
| `pnpm -r typecheck` | pass |
| `pnpm -r lint` | 0 lỗi, 1 cảnh báo (`AuthPages`, 695 dòng) |
| `pnpm -r build` | pass (Nest và Vite) |
| Test API (Jest) | 74 suite, 940 test pass |
| Test web (Vitest) | 31 file, 270 test pass |
| `test:integration` (MongoDB 8.2, replica set local) | 4/4 pass |

**Chưa chạy:**
- **E2E (Playwright):** `apps/api/.env` trỏ vào Atlas thật, nên chạy e2e sẽ ghi dữ liệu vào đó.
- **Các script RAG/Ollama:** cần Ollama chạy local.
- **Kiểm tra giao diện thủ công.**

## Việc nên làm tiếp

1. **Chạy e2e trên một DB local đã seed** trước khi merge, để kiểm chứng giao diện của Phase 4.
2. **Mở PR** từ `refactor/code-quality`. Nên merge `feature/skill-level-progression` trước, vì nhánh refactor nằm trên nhánh đó.
3. **Tách tiếp `AuthPages`** (716 dòng, file duy nhất còn bị lint cảnh báo).
4. **Làm lại package contracts** khi web bắt đầu dùng chung kiểu response với API.
