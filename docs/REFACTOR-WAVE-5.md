# Báo cáo refactor đợt 5

Ngày: 2026-11-18. Nhánh `refactor/code-quality`. Đợt 5 theo [LONG-CODE-AUDIT.md](LONG-CODE-AUDIT.md): các component đã tách một phần ở Phase 4, nay làm tiếp.

**Trạng thái: đã xong và đã kiểm chứng bằng test cùng build, chưa commit, đang chờ duyệt.**

## Kết quả đo

Đo bằng cùng script TypeScript AST dùng trong bản rà soát. Với component React, số dòng tính cả JSX.

| Component / hàm | Trước (dòng / nhánh / sâu) | Sau (dòng / nhánh / sâu) |
|---|---|---|
| `profile/ProfilePage.tsx` `ProfilePage` | **491** / 32 / 2 | 417 / 25 / 2 |
| `community/QuestionDetailPage.tsx` `QuestionDetailPage` | **467** / 31 / 2 | 342 / 27 / 2 |
| `studio/components/CourseWorkspace.tsx` `CourseEditor` | 373 / 18 / 3 | 231 / 12 / 3 |
| `community/CommunityPages.tsx` `QuestionsPage` | 292 / 27 / 5 | 260 / 19 / 5 |
| `courses/CourseStudentReviews.tsx` `CourseStudentReviews` | 303 / 25 / **7** | 249 / 14 / 2 |
| `features/auth/AuthPages.tsx` | 1 file **716** dòng | 6 file trang (59–146 dòng) + `auth-shared.tsx` (171) |

| File | Trước | Sau |
|---|---:|---:|
| `ProfilePage.tsx` | 564 | 492 |
| `ProfileSections.tsx` | 569 | 373 |
| `QuestionDetailPage.tsx` | 519 | 371 |
| `CommunityPages.tsx` | 503 | 473 |
| `CourseWorkspace.tsx` | 548 | 410 |
| `CourseStudentReviews.tsx` | 467 | 500 (`OwnReviewPanel` nằm cùng file, thêm khai báo prop) |
| `AuthPages.tsx` | 716 | đã xóa |

**Cảnh báo `max-lines` cuối cùng (`AuthPages.tsx`) đã hết:** `pnpm -r lint` giờ 0 lỗi, 0 cảnh báo. File `.tsx` lớn nhất còn lại là `admin/AdminPage.tsx` (614 dòng thô, dưới ngưỡng 600 khi bỏ dòng trống và comment).

## Từng thay đổi

JSX được **chuyển theo đúng khoảng dòng** từ file cũ, chỉ thay các trình xử lý sự kiện bằng prop.

### 1. `AuthPages` (đăng nhập, đăng ký…)

- **Mỗi trang một file trong [features/auth/pages/](../apps/web/src/features/auth/pages/):** `LoginPage`, `RegisterPage`, `VerifyEmailPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `GoogleCallbackPage`.
- **Phần dùng chung chuyển sang [auth-shared.tsx](../apps/web/src/features/auth/auth-shared.tsx):** `AuthLayout`, `PasswordInput`, `useAuthCapabilities`, `googleErrorMessage`, `VerificationDelivery`.
- **`App.tsx`:** các `lazy(import(...))` trỏ vào file trang mới. Mỗi trang giờ là một chunk riêng khi build.
- **`AuthPages.spec.tsx`:** chỉ đổi dòng import, không đổi test nào.

### 2. `CourseEditor` (studio)

- **[CurriculumSection.tsx](../apps/web/src/features/studio/components/CurriculumSection.tsx):** danh sách module và bài học.
- **[CourseEditorDialogs.tsx](../apps/web/src/features/studio/components/CourseEditorDialogs.tsx):** `CurriculumRemovalDialog` (xóa module/bài học), `VideoRemovalDialog` (xóa video), và type `CurriculumRemoval`.

### 3. `CourseStudentReviews`

- **Component `OwnReviewPanel`** thay chuỗi ternary 6 nhánh (đang kiểm tra đăng nhập, chưa đăng nhập, đang tải, lỗi, đang sửa, đã có đánh giá) bằng `return` sớm. Độ sâu JSX giảm từ 7 xuống 2.

### 4. `QuestionsPage` (feed cộng đồng)

- **Hàm thuần `feedFilters(params, q)`** trong [question-feed.ts](../apps/web/src/features/community/question-feed.ts): đọc `tag`, `sort`, `page` từ URL, kèm kiểm tra giá trị hợp lệ, và tạo `filterKey` ổn định.
- **Hook `useFeedScrollRestoration`** (cùng file): phần lưu và khôi phục vị trí cuộn khi quay lại feed.

### 5. `QuestionDetailPage`

- **Hook [useQuestionVotes.ts](../apps/web/src/features/community/useQuestionVotes.ts):** query phiếu bầu, mutation bầu chọn có cập nhật lạc quan, và hàm `updateVoteScore`. Code được chuyển nguyên văn; hook trả về `{ activeVotes, votesUnavailable, votesError, vote }`.

### 6. `ProfilePage`

- **[ProfileEditSections.tsx](../apps/web/src/features/profile/ProfileEditSections.tsx)** (mới): `AcademicProfileSection`, `AccountSection` (chuyển từ `ProfileSections.tsx`) và `SubjectsSection` (tách từ `ProfilePage`).
- **`ProfileSections.tsx`** giờ chỉ còn các phần hiển thị.

## Chưa làm so với hướng sửa

- **`QuestionsPage`: tách `QuestionFilters` và `QuestionFeed`.** Độ sâu vẫn là 5, do các điều kiện hiển thị lồng nhau trong JSX của feed. Mình dừng ở phần logic (bộ lọc, cuộn), vì đó là phần test được.
- **`QuestionDetailPage`: tách `AnswerComposer`.** Form trả lời chỉ khoảng 30 dòng và dùng chung `action()`/`actionPending` với cả trang. Tách ra phải truyền 4–5 prop mà không làm trang dễ đọc hơn bao nhiêu.
- **`ProfilePage`: gộp các handler lưu vào `useProfileActions()`.** Các handler dùng state riêng của từng phần. Gom lại là đổi luồng state, rủi ro hơn hẳn một lần chuyển code thuần cơ học. Component vẫn 417 dòng.
- **`LearnCoursePage`: tách trình phát video và danh sách bài học** (phần tùy chọn). Chưa làm; file vẫn 530 dòng.

## Test

| | Trước | Sau |
|---|---:|---:|
| Test web (Vitest) | 335 | 343 |
| Test API (Jest) | 979 | 979 |

**Test mới:** `question-feed.spec.ts`, 8 test: giá trị mặc định, key ổn định cho tag/sort/page/tìm kiếm, `page` không hợp lệ (`0`, `-2`, `1.5`, `1001`, `abc`) về trang 1, `sort` lạ về `newest`.

**Spec có sẵn dùng làm lưới an toàn**, đều pass:
- `AuthPages.spec.tsx` (21 test, chỉ sửa import);
- spec của studio (33 test), courses (78 test), community (39 test), profile (16 test).

**Không có test cũ nào bị sửa nội dung.**

## Kiểm chứng

| Hạng mục | Kết quả |
|---|---|
| `pnpm -r typecheck` | pass |
| `pnpm -r lint` | 0 lỗi, 0 cảnh báo |
| Vitest web | 37 file, 343 test pass |
| Jest API | 78 suite, 979 test pass |
| `pnpm -r build` | pass |

**Chưa kiểm chứng:**
- **Giao diện thật:** chưa mở trên trình duyệt. Nên xem qua: đăng nhập/đăng ký/quên mật khẩu/đăng nhập Google; trang sửa khóa học (xóa module, bài học, video); đánh giá khóa học; feed cộng đồng (lọc, quay lại giữ vị trí cuộn); trang câu hỏi (bầu chọn); trang hồ sơ (lưu môn học).
- **E2E:** chưa chạy, vì `.env` của API trỏ vào Atlas thật.

## File thay đổi

| File | Thay đổi |
|---|---|
| `auth/AuthPages.tsx` | Đã xóa |
| `auth/auth-shared.tsx` (mới) | Layout, input mật khẩu, hook và hàm dùng chung |
| `auth/pages/*.tsx` (mới, 6 file) | Mỗi trang một file |
| `auth/AuthPages.spec.tsx` | Đổi import |
| `App.tsx` | Đổi đường dẫn lazy import |
| `studio/components/CourseWorkspace.tsx` | Dùng `CurriculumSection` và hai dialog |
| `studio/components/CurriculumSection.tsx` (mới) | Danh sách module/bài học |
| `studio/components/CourseEditorDialogs.tsx` (mới) | 2 dialog xóa |
| `courses/CourseStudentReviews.tsx` | Thêm `OwnReviewPanel` |
| `community/question-feed.ts` + `.spec.ts` (mới) | `feedFilters`, `useFeedScrollRestoration`, 8 test |
| `community/CommunityPages.tsx` | Dùng hai hàm trên |
| `community/useQuestionVotes.ts` (mới) | Hook bầu chọn |
| `community/QuestionDetailPage.tsx` | Dùng `useQuestionVotes` |
| `profile/ProfileEditSections.tsx` (mới) | 3 phần chỉnh sửa hồ sơ |
| `profile/ProfileSections.tsx` | Bỏ các phần chỉnh sửa |
| `profile/ProfilePage.tsx` | Dùng `ProfileEditSections` |

## Sau đợt 5

Đây là đợt cuối trong kế hoạch của [LONG-CODE-AUDIT.md](LONG-CODE-AUDIT.md#hướng-sửa-theo-từng-folder). Các mục "Chưa làm" ở trên có thể gom thành một đợt 6 nhỏ nếu bạn muốn.
