# Báo cáo refactor đợt 4

Ngày: 2026-11-18. Nhánh `refactor/code-quality`. Đợt 4 theo [LONG-CODE-AUDIT.md](LONG-CODE-AUDIT.md): các component lớn nhất của web.

**Trạng thái: đã xong và đã kiểm chứng bằng test cùng build, chưa commit, đang chờ duyệt.** Đợt 5 chỉ bắt đầu sau khi bạn duyệt báo cáo này.

## Kết quả đo

Đo bằng cùng script TypeScript AST dùng trong bản rà soát. Với component React, số dòng tính cả JSX.

| Component / hàm | Trước (dòng / nhánh / sâu) | Sau (dòng / nhánh / sâu) |
|---|---|---|
| `learning-advisor/LearningAdvisorPage.tsx` `AdvisorWorkspace` | **553** / **51** / 5 | 285 / 19 / 5 |
| `admin/components/CourseManagement.tsx` `CourseManagement` | **541** / 33 / 4 (12 useState) | 311 / 19 / 4 |
| `admin/components/UserManagement.tsx` `UserManagement` | 372 / 23 / 3 | 249 / 16 / 3 |
| `studio/components/QuizBuilder.tsx` `QuizBuilder` | 412 / 15 / 2 | 356 / 8 / 1 |
| `courses/LearnCoursePage.tsx` `LearnCoursePage` | 515 / 34 / 1 | 496 / 34 / 1 |
| ↳ `saveProgress` | 72 / **21** / 2 | 53 / 9 / 2 |

| File | Trước | Sau |
|---|---:|---:|
| `LearningAdvisorPage.tsx` | 589 | 318 |
| `CourseManagement.tsx` | 595 | 339 |
| `UserManagement.tsx` | 418 | 455 (`UserRow` và `StatusDialog` nằm cùng file, nên tổng dòng tăng do thêm khai báo prop) |
| `QuizBuilder.tsx` | 421 | 429 (`QuizConfirmDialog` nằm cùng file) |
| `LearnCoursePage.tsx` | 544 | 530 |

## Từng thay đổi

JSX được **chuyển theo đúng khoảng dòng** từ file cũ, chỉ thay các trình xử lý sự kiện bằng prop. Các phép thay thế đều được kiểm tra là khớp đúng một chỗ.

### 1. `AdvisorWorkspace` (Learning Advisor)

- **Hàm thuần mới trong [advisor-state.ts](../apps/web/src/features/learning-advisor/advisor-state.ts):**
  - `conversationMessages(pages, conversationId)`: gộp các trang tin nhắn theo thứ tự cũ nhất trước, bỏ tin trùng và tin của cuộc hội thoại khác.
  - `advisorErrorMessage(error)`: thay ternary 4 tầng đổi lỗi thành thông báo.
- **Component mới trong [AdvisorPanels.tsx](../apps/web/src/features/learning-advisor/AdvisorPanels.tsx):** `ChatWelcome`, `ChatMessage`, `ProcessingNotice`, `GoalPanel`, `ProposalPanel`, `ActiveRoadmapPanel`, `ClearChatDialog`.
- **Còn lại:** độ sâu vẫn là 5, do ternary loading/lỗi/dữ liệu ở đầu component. Mình chưa đổi chỗ này thành `return` sớm, vì `Modal` xóa chat nằm ngoài ternary đó và phải luôn được hiển thị.

### 2. `CourseManagement` và `UserManagement` (trang admin)

- **Hook [use-search-paging.ts](../apps/web/src/features/admin/components/use-search-paging.ts)** (`searchDraft`, `search`, `page`, `submitSearch`, `clearSearch`): thay phần state tìm kiếm và phân trang đang lặp y hệt ở hai component.
- **`CourseManagement`:**
  - Mỗi dòng của bảng (callback 158 dòng) thành component `CourseRow`.
  - Hai hộp thoại thành `ModerationDialog` và `PlatformFeeDialog`.
  - Hai hàm mở hộp thoại, `openModeration()` và `openFeeDialog()`, thay cho các nút trong dòng tự đặt 3–4 state.
  - Các type, nhãn trạng thái và hàm `moderationMessage()` (thay ternary 4 nhánh) chuyển sang [course-management.shared.ts](../apps/web/src/features/admin/components/course-management.shared.ts).
- **`UserManagement`:** dòng của bảng thành `UserRow`, hộp thoại xác nhận thành `StatusDialog`.
- **Khác biệt nhỏ:** nút "Reject" giờ cũng đặt lại `revokeAccess = false`, vì dùng chung hàm `openModeration`. Giá trị này chỉ được dùng trong hộp thoại "Hide", và mỗi lần mở hộp thoại đó đều đặt lại nó, nên người dùng không thấy khác biệt.
- **Thêm `setPage` vào danh sách dependency của một `useEffect`:** `setPage` giờ đến từ hook nên ESLint không nhận ra nó ổn định. Nó vốn là setter của `useState`, nên thay đổi này không ảnh hưởng gì.

### 3. `QuizBuilder` (tạo quiz)

- **Hàm thuần [quiz-draft.ts](../apps/web/src/features/studio/components/quiz-draft.ts) `quizCopyDraft()`:** tạo bản nháp từ một quiz có sẵn, chỉ giữ câu hỏi đã duyệt, chủ đề còn hoạt động và khóa học còn tồn tại; trả về thêm cờ `skipped`. Hàm `duplicate()` trong component giảm từ khoảng 34 dòng xuống 16.
- **Hộp thoại lưu trữ/nhân bản quiz** thành `QuizConfirmDialog`.
- **Không làm:** gom 4 field của form vào một `useReducer`, như hướng sửa đã gợi ý. 4 state đó độc lập với nhau; gom lại sẽ phải sửa mọi `onChange` mà không làm code dễ đọc hơn.

### 4. `LearnCoursePage` (trang học)

- **Hàm thuần mới trong [lesson-progress.ts](../apps/web/src/features/courses/lesson-progress.ts):**
  - `progressReport(video, lastWatched, force)`: quy tắc lưu tiến độ, gồm mỗi 10 giây xem thêm, ngay khi vượt mốc 80%, và luôn lưu khi được ép (`force`).
  - `lessonJustCompleted()` và `progressStatusChanged()`: hai phép so sánh giữa tiến độ cũ và mới.

  Nhờ đó `saveProgress` giảm từ 21 nhánh xuống 9.
- **Không làm:** tách trình phát video và danh sách bài học thành component riêng, như hướng sửa đã gợi ý. Component vẫn 496 dòng. Mình dừng ở phần logic khó test, vì đó là phần có giá trị nhất; phần JSX còn lại có thể tách ở đợt 5 nếu bạn muốn.

## Test

| | Trước | Sau |
|---|---:|---:|
| Test web (Vitest) | 317 | 335 |
| Test API (Jest) | 979 | 979 |

**Test mới:**
- **`advisor-state.spec.ts`, 8 test:** thứ tự tin nhắn, bỏ tin trùng, cuộc hội thoại khác, từng loại lỗi.
- **`quiz-draft.spec.ts`, 3 test:** sao chép đầy đủ; bỏ qua câu hỏi chưa duyệt, chủ đề không hoạt động và khóa học không còn; giới hạn độ dài tiêu đề.
- **`lesson-progress.spec.ts`, 7 test:** mỗi 10 giây, vượt mốc 80%, video đã xem hết, không rõ thời lượng, `force`, cùng hai hàm so sánh. Trước đợt này, quy tắc lưu tiến độ không có test riêng.

**Spec có sẵn dùng làm lưới an toàn**, đều pass mà không phải sửa:
- `LearningAdvisorPage.spec.tsx` (14 test);
- `CourseManagement.spec.tsx` (8 test) và `UserManagement.spec.tsx` (4 test);
- `QuizBuilder.spec.tsx` (4 test);
- `LearnCoursePage.spec.tsx` (9 test).

**Không có test cũ nào bị sửa.** Có 2 lần chính test mới của mình viết sai kỳ vọng: tên class của icon lucide ở đợt 1, và đầu vào của case "video đã xem hết" ở đợt này. Cả hai lần mình đều sửa test, không sửa code.

## Kiểm chứng

| Hạng mục | Kết quả |
|---|---|
| `pnpm -r typecheck` | pass |
| `pnpm -r lint` | 0 lỗi; 1 cảnh báo cũ (`AuthPages`) |
| Vitest web | 36 file, 335 test pass |
| Jest API | 78 suite, 979 test pass |
| `pnpm -r build` | pass |

**Chưa kiểm chứng:**
- **Giao diện thật:** chưa ai mở 5 trang này trên trình duyệt để xem. Đây là đợt đụng tới UI nhiều nhất, nên mình đề nghị bạn xem qua Learning Advisor, trang quản lý khóa học và người dùng của admin, trang tạo quiz, và trang học (xem video tới mốc 80%) trước khi duyệt.
- **E2E:** chưa chạy, vì `.env` của API trỏ vào Atlas thật.

## File thay đổi

| File | Thay đổi |
|---|---|
| `learning-advisor/LearningAdvisorPage.tsx` | Dùng các panel và hàm thuần mới |
| `learning-advisor/AdvisorPanels.tsx` (mới) | 7 component |
| `learning-advisor/advisor-state.ts` (mới) + `.spec.ts` | 2 hàm thuần, 8 test |
| `admin/components/CourseManagement.tsx` | Dùng `useSearchPaging`, `CourseRow` và các dialog |
| `admin/components/CourseManagementParts.tsx` (mới) | `CourseRow`, `ModerationDialog`, `PlatformFeeDialog` |
| `admin/components/course-management.shared.ts` (mới) | Type, nhãn trạng thái, `moderationMessage` |
| `admin/components/use-search-paging.ts` (mới) | Hook dùng chung |
| `admin/components/UserManagement.tsx` | Dùng `useSearchPaging`; thêm `UserRow` và `StatusDialog` |
| `studio/components/QuizBuilder.tsx` | Dùng `quizCopyDraft`; thêm `QuizConfirmDialog` |
| `studio/components/quiz-draft.ts` (mới) + `.spec.ts` | 3 test |
| `courses/LearnCoursePage.tsx` | Dùng các hàm thuần cho tiến độ |
| `courses/lesson-progress.ts` (mới) + `.spec.ts` | 7 test |

## Đợt 5 (chờ duyệt)

`ProfilePage`, `QuestionDetailPage`, `CourseEditor`, `QuestionsPage`, `CourseStudentReviews` và `AuthPages`, theo [LONG-CODE-AUDIT.md](LONG-CODE-AUDIT.md#hướng-sửa-theo-từng-folder). Nếu bạn muốn, đợt 5 có thể làm thêm phần còn lại của `LearnCoursePage`: tách trình phát video và danh sách bài học.
