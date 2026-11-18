# Rà soát code dài và khó hiểu

Ngày: 2026-11-18. Nhánh `refactor/code-quality`, commit `fb589f3`. Báo cáo gồm danh sách code dài hoặc khó hiểu, và phần [Hướng sửa theo từng folder](#hướng-sửa-theo-từng-folder) ở cuối. Chưa có đoạn code nào bị sửa.

## Cách rà soát

- **Công cụ:** một script dùng TypeScript compiler API phân tích cú pháp từng file và đo mỗi hàm, method, arrow function và React component. Với mỗi hàm, script đo ba thứ:
  - **Dòng:** độ dài hàm.
  - **Nhánh:** số chỗ rẽ nhánh, gồm `if`, `? :`, `&&`, `||`, `??`, `case` và `catch`.
  - **Sâu:** số tầng lồng nhau tối đa của `if`, vòng lặp, `try`, `switch` và `? :`.
- **Ngưỡng:** hàm **trên 50 dòng**, hoặc hàm ngắn hơn nhưng có **từ 12 nhánh trở lên**. Hàm con lồng trong hàm khác được đo riêng, ghi "(lồng)".
- **Phạm vi:** `apps/api/src` và `apps/web/src`, **tính cả** migration và `seed.ts`. **Không tính** file test (`*.spec.ts`), integration test (`*.integration.ts`) và thư mục `scripts/`.
- **Với React:** độ dài component đã bao gồm JSX, nên component dài chưa chắc khó đọc. Phần web được xếp mức chủ yếu theo lượng state (`useState`, `useQuery`) và logic rẽ nhánh, không theo số dòng.

**Mức độ:**

| Mức | Nghĩa |
|---|---|
| **Cao** | Dài **và** khó theo dõi: lồng sâu, nhiều nhánh, hoặc một hàm làm nhiều việc. Các mục này mình đã đọc kỹ. |
| **Trung bình** | Dài nhưng đọc tuần tự được. Có thể tách cho gọn, không gấp. Xếp mức theo số đo và đọc lướt. |
| **Thấp** | Dài vì dữ liệu hoặc khai báo (seed, migration, vẽ PDF, JSX tĩnh, form), hoặc là hàm thuần có một chuỗi quyết định thẳng. Không cần làm gì. |

## Tóm tắt

| | Số hàm vượt ngưỡng | Mức Cao |
|---|---:|---:|
| Backend (`apps/api`) | 64 | 8 |
| Frontend (`apps/web`) | 86 | 12 |

Phần còn lại là mức Trung bình hoặc Thấp. Hàm con lồng bên trong (callback, closure) được gộp vào dòng của hàm chứa nó, nên số dòng trong bảng ít hơn tổng số hàm vượt ngưỡng. Trong mỗi mục, các mức **Cao** được liệt kê trước. Tên file tính từ `apps/api/src/` hoặc `apps/web/src/`.

---

## Backend (`apps/api/src`)

### `learning-roadmap/`

| Vị trí | Hàm | Dòng | Nhánh | Sâu | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|
| `services/learning-sources.service.ts:45` | `forContext` | 147 | 18 | **7** | **Cao** | 7 tầng if/else lồng nhau; một biến `fallbackReason` bị gán ở 7 chỗ khác nhau, phải lần từng tầng mới biết kết quả cuối |
| `services/learning-assistant.ai.ts:271` | `compose` | **206** | 17 | 3 | **Cao** | Một cờ `roadmap` đổi cả JSON schema, prompt, cách validate và lời nhắc sửa trong cùng một hàm; bên trong còn lồng một closure `validate` 63 dòng (dòng 379) |
| `utils/learning-sources.logic.ts:37` | `rankSources` (+ callback 90 dòng ở :45) | 103 | 11 | 2 | Trung bình | Hàm thuần, nhưng điều kiện lọc là ternary lồng; một callback 90 dòng |
| `utils/catalog.ts:35` | `auditCourse` | 88 | 13 | 3 | Trung bình | Dựng metadata và kiểm tra lỗi trong một hàm |
| `services/course-index.service.ts:92` | `reindex` | 82 | 8 | 3 | Trung bình | 10 lần `await` tuần tự |
| `services/learning-assistant.ai.ts:173` | `selectRecommendations` | 70 | 1 | 1 | Trung bình | Phần lớn là prompt và schema |
| `services/learning-context.service.ts:21` | `forUser` | 64 | 5 | 1 | Trung bình | Tải và dựng context trong một hàm |
| `services/learning-assistant.store.ts:87` | `begin` | 56 | 0 | 0 | Trung bình | Một update có điều kiện dài |
| `services/learning-assistant.service.ts:615` / `:454` / `:312` | `roadmap` / `turn` / `recommend` | 66 / 58 / 52 | 2 / 4 / 10 | 1–2 | Thấp | Vừa refactor ở Phase 5; đọc tuần tự được |

### `courses/`

| Vị trí | Hàm | Dòng | Nhánh | Sâu | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|
| `services/course-payment.service.ts:77` | `checkout` | 119 | **22** | 3 | **Cao** | Trộn bốn việc trong một hàm: kiểm tra giá, kiểm tra cấu hình SePay, tạo hoặc khôi phục payment, và cơ chế "giành quyền" khởi tạo link thanh toán. Liên quan tiền |
| `services/tutor-analytics.service.ts:132` | `quizPerformance` | 112 | 6 | **5** | **Cao** | Pipeline cộng một vòng lặp cursor cộng dồn vào hai Map, lồng 5 tầng |
| `services/course-payment.service.ts:264` | `fulfilSePayIpn` | 114 | 14 | 1 | Trung bình | Chuỗi kiểm tra thẳng (chữ ký, 3 schema) rồi transaction và gửi thông báo; dài nhưng tuần tự. Liên quan tiền |
| `services/tutor-analytics.service.ts:245` | `overview` | **152** | 3 | 1 | Trung bình | Dài vì 5 aggregation chạy song song và một object rỗng 17 dòng; điều kiện `$type: 'objectId'` lặp lại khắp file |
| `services/tutor-analytics.service.ts:77` | `completedByCourse` | 54 | 3 | 3 | Trung bình | Pipeline dài |
| `services/learning.service.ts:49` | `list` | 70 | 15 | 2 | Trung bình | Dựng filter tìm kiếm, lọc theo rating và sắp xếp trong một hàm |
| `services/course-student-reviews.service.ts:198` / `:140` | `list` / `analytics` | 64 / 57 | 3 | 1–2 | Trung bình | Pipeline và map kết quả |
| `services/learning-progress.service.ts:284` | `listMyLearningProgress` | 60 | 1 | 1 | Trung bình | Tải và map dữ liệu |
| `services/learning-progress.service.ts:226` | `updateWatchTime` | 57 | 11 | 2 | Trung bình | Tính ngưỡng 80% xen với các lần ghi DB |
| `services/learning-progress.service.ts:169` | `setLessonCompletion` | 56 | 7 | 3 | Trung bình | Nhánh hoàn thành và bỏ hoàn thành xen nhau |
| `services/course-upload.service.ts:151` | `removeVideo` | 55 | 3 | 1 | Trung bình | Dài nhưng tuần tự |
| `utils/sepay-checkout.ts:16` | `initSePayCheckout` | 51 | 8 | 2 | Trung bình | Gọi HTTP và xử lý kết quả |
| `utils/learning-progress.ts:31` | `summarizeLessonProgress` | 64 | 16 | 2 | Thấp | Hàm thuần, các bước thẳng |

### `assessment/`

| Vị trí | Hàm | Dòng | Nhánh | Sâu | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|
| `services/assessment-analytics.service.ts:196` | `skillEstimates` (+ callback :215) | 91 (+65) | 2 (+16) | 3 | **Cao** | Một callback 65 dòng với 16 nhánh nằm ngay trong biểu thức `return` |
| `services/assessment-analytics.service.ts:407` | `practiceQuizzes` | 79 | 14 | 3 | Trung bình | Tải theo lô 500 cộng lọc nhiều điều kiện |
| `services/assessment-analytics.service.ts:108` | `history` | 72 | 3 | 1 | Trung bình | Tải và map dữ liệu |
| `services/assessment-analytics.service.ts:487` | `practiceAnswers` | 40 | 14 | 2 | Trung bình | Ngắn nhưng nhiều nhánh |
| `services/assessment.service.ts:316` | `persistScoredAttempt` | 80 | 3 | 2 | Trung bình | 7 lần `await` trong transaction |
| `services/assessment.service.ts:240` / `:126` | `submit` / `createQuiz` | 75 / 62 | 8 / 6 | 2 | Trung bình | Tuần tự |
| `services/comprehensive-assessment.service.ts:212` | `submit` (+ transaction :214) | 78 (+73) | 0 (+10) | 1 | Trung bình | Logic nằm trong callback transaction 73 dòng |
| `services/comprehensive-assessment.service.ts:147` / `:320` | `start` / `eligibleBank` | 55 / 54 | 0 / 3 | 0–1 | Trung bình | Dài nhưng thẳng |
| `utils/provisional-skill-estimate.ts:131` | `calculateProvisionalProgressGuidance` | 75 | 10 | 2 | Trung bình | Hàm thuần nhưng dài |
| `utils/assessment-analytics.ts:51` | `summarizeAssessments` | 66 | 5 | 3 | Trung bình | Gom nhóm và tính toán |
| `utils/comprehensive-assessment.ts:45` | `eligibleQuestionPools` | 46 | 16 | 2 | Trung bình | Ngắn nhưng nhiều nhánh |
| `utils/provisional-skill-estimate.ts:56` | `calculateProvisionalSkillEstimate` | 59 | 12 | 6 | Thấp | Hàm thuần, một chuỗi `else if` thẳng; đọc được |

### `auth/`

| Vị trí | Hàm | Dòng | Nhánh | Sâu | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|
| `services/google-auth.service.ts:73` | `googleCallback` | 103 | **25** | 3 | **Cao** | Một khối `try` khoảng 80 dòng làm liền bốn việc: kiểm tra transaction, đổi code lấy token, verify id token, tìm hoặc tạo user. Rất nhiều nhánh |
| `services/profile-overview.service.ts:41` | `profileOverview` | **151** | 3 | 1 | Trung bình | Tải 6 nguồn dữ liệu rồi map khóa học, tiến độ và đánh giá trong cùng một hàm |
| `services/profile-overview.service.ts:193` | `communityContributions` | 62 | 2 | 1 | Trung bình | Tải và map dữ liệu |
| `services/google-auth.service.ts:177` | `resolveGoogleUser` | 53 | 12 | 2 | Trung bình | Ba trường hợp (đã liên kết, trùng email, user mới) cộng xử lý race |

### `recommendations/`, `notifications/`, `certificates/`, `admin/`, `storage/`, `community/`, `common/`

| Vị trí | Hàm | Dòng | Nhánh | Sâu | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|
| `recommendations/recommendation.service.ts:64` | `forUser` (+ callback :100) | 126 (+67) | 2 (+7) | 2 | **Cao** | Tải dữ liệu và chấm điểm trộn lẫn; phần chấm điểm là một callback 67 dòng |
| `notifications/services/notification-presenter.service.ts:86` | `entityDetails` | 85 | 12 | 4 | **Cao** | Cùng một khối code lặp lại 3 lần cho question, course và quiz |
| `notifications/services/notification-presenter.service.ts:34` | `present` | 51 | 1 | 1 | Trung bình | Map dữ liệu |
| `certificates/certificate.service.ts:61` | `issueIfEligible` (+ transaction :67) | 77 (+70) | 1 (+7) | 1 | Trung bình | 11 lần `await`; logic nằm trong transaction |
| `certificates/certificate-pdf.ts:28` | `renderCertificatePdf` | 95 | 1 | 1 | Thấp | Các lệnh vẽ PDF tuần tự |
| `admin/admin-courses.service.ts:29` | `list` | 73 | 6 | 1 | Trung bình | Lọc, phân trang và tính phí trong một hàm |
| `storage/object-storage.service.ts:142` / `:238` | `createVideoUpload` / `completeVideoUpload` | 54 / 54 | 2–3 | 1 | Trung bình | Tuần tự |
| `community/services/community.service.ts:99` | `feed` | 47 | **18** | 2 | Trung bình | Ngắn nhưng 18 nhánh (cursor, bộ lọc, sắp xếp) |
| `common/filters/global-exception.filter.ts:55` | `payload` | 42 | 12 | 3 | Trung bình | Nhiều loại lỗi được map trong một hàm |
| `config.ts:51` | `validateEnvironment` | 58 | 16 | 3 | Thấp | Danh sách kiểm tra biến môi trường; đọc thẳng được |

### `seed.ts` và `database/migrations/`

| Vị trí | Hàm | Dòng | Mức | Vì sao |
|---|---|---:|---|---|
| `seed.ts:14` | `seed` | **266** | Thấp | Phần lớn là dữ liệu mẫu |
| `database/migrations/011-learning-progress-tracking.ts:16` | `up` | 118 | Thấp | Migration chỉ chạy một lần |
| `database/migrations/003-schema-reference-types.ts:7` | `up` | 97 | Thấp | Như trên |
| `database/migrations/001-baseline.ts:7` | `up` | 63 | Thấp | Như trên |

---

## Frontend (`apps/web/src`)

### `features/learning-advisor/`, `features/courses/`

| Vị trí | Hàm hoặc component | Dòng | Nhánh | Sâu | State | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|---|
| `learning-advisor/LearningAdvisorPage.tsx:37` | `AdvisorWorkspace` | **553** | **51** | 5 | 4 useState | **Cao** | Một component dài nhất web. Ternary 3 tầng cho loading, lỗi và dữ liệu; danh sách tin nhắn có nhiều nhãn hiển thị theo điều kiện |
| `courses/LearnCoursePage.tsx:30` | `LearnCoursePage` (+ `saveProgress` :250) | 515 (+72) | 34 (+21) | 2 | 4 useQuery | **Cao** | Trang lớn; trong đó `saveProgress` vừa tính ngưỡng lưu tiến độ vừa cập nhật nhiều cache |
| `courses/CheckoutSuccessPage.tsx:18` | `CheckoutSuccessPage` | 144 | **37** | **8** | | **Cao** | Trạng thái thanh toán được suy ra từ nhiều cờ boolean và ternary lồng 8 tầng |
| `courses/CourseStudentReviews.tsx:25` | `CourseStudentReviews` | 303 | 25 | **7** | 3 useQuery, 2 useMutation | **Cao** | JSX lồng 7 tầng |
| `courses/CoursePages.tsx:222` | `CourseDetailPage` (+ `enrol` :256) | 217 (+65) | 25 (+13) | 6 | 3 useQuery | **Cao** | `enrol` có 13 nhánh, lồng 4 tầng |
| `courses/LearningSkillEstimates.tsx:222` | `LearningSkillEstimates` (+ `TopicProgressGuidance` :47) | 215 (+117) | 17 (+18) | 3–4 | | Trung bình | Nhiều điều kiện hiển thị |
| `courses/CoursePages.tsx:21` | `CoursesPage` | 166 | 19 | 3 | | Trung bình | Bộ lọc và danh sách |
| `courses/LearningAssessments.tsx:10` | `LearningAssessments` | 154 | 10 | 3 | | Trung bình | |
| `courses/LearningCourses.tsx:21` / `:162` | `LearningCourses` / `CourseProgressCard` | 140 / 69 | 13 / 13 | 2–3 | | Trung bình | |
| `courses/CourseStudentReviews.tsx:365` | `StudentReviewForm` | 103 | 8 | 2 | | Trung bình | |
| `courses/MyLearningPage.tsx:17` | `MyLearningPage` | 72 | 4 | 2 | | Thấp | Chủ yếu JSX |
| `courses/LearningSkillEstimates.tsx:165` | `TopicEstimateDetails` | 56 | 6 | 2 | | Thấp | |
| `learning-advisor/RoadmapView.tsx:55`, `LearningRoadmapSummary.tsx:7` | | 92, 86 | ≤8 | ≤4 | | Thấp | Chủ yếu JSX |

### `features/admin/`

| Vị trí | Component | Dòng | Nhánh | Sâu | State | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|---|
| `admin/components/CourseManagement.tsx:55` | `CourseManagement` (+ callback `courses.map` :288) | **541** (+158) | 33 | 4 | **12 useState** | **Cao** | 12 state trong một component; mỗi dòng của bảng là một callback 158 dòng |
| `admin/components/UserManagement.tsx:47` | `UserManagement` (+ callback :242) | 372 (+94) | 23 | 3 | 8 useState | **Cao** | Tương tự: nhiều state, callback dòng dài |
| `admin/AdminPage.tsx:29` | `AdminPage` | 302 | 19 | 3 | | Trung bình | Ba tab trong một component |
| `admin/AdminPage.tsx:455` / `:332` | `TagRow` / `TagCatalogue` | 160 / 122 | 7 / 4 | 1–2 | | Trung bình | |

### `features/profile/`, `features/community/`

| Vị trí | Component | Dòng | Nhánh | Sâu | State | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|---|
| `profile/ProfilePage.tsx:74` | `ProfilePage` | 491 | 32 | 2 | 9 useState, 3 useQuery | **Cao** | Đã tách một lần ở Phase 4, nhưng phần còn lại vẫn là một component 491 dòng với 4 handler lưu dữ liệu |
| `community/QuestionDetailPage.tsx:53` | `QuestionDetailPage` | 467 | 31 | 2 | 7 useState, 4 useQuery | **Cao** | Tương tự: đã tách file, nhưng component chính vẫn dài |
| `community/CommunityPages.tsx:38` | `QuestionsPage` | 292 | 27 | 5 | | **Cao** | Bộ lọc, feed và nhiều điều kiện hiển thị, lồng 5 tầng |
| `community/QuestionThread.tsx:25` / `:308` / `:209` | `AnswerCard` / `CommentItem` / `CommentThread` | 183 / 118 / 98 | 14 / 9 / 5 | 1–2 | | Trung bình | |
| `community/CommunityPages.tsx:382` | `AskQuestionPage` | 122 | 9 | 3 | | Trung bình | |
| `community/useNewQuestions.ts:7` | `useNewQuestions` (+ effect :22) | 78 (+60) | 2–4 | 1 | | Trung bình | Logic socket nằm trong `useEffect` 60 dòng |
| `profile/PublicProfilePage.tsx:55` | `PublicProfilePage` | 148 | 14 | 2 | | Trung bình | |
| `profile/ProfileSections.tsx` (`AccountSection`, `AcademicProfileSection`, `AssessmentSection`, `ContributionSection`) | | 65–93 | ≤7 | ≤1 | | Thấp | JSX trình bày |
| `profile/ProfileAvatarRemoval.tsx:10`, `community/QuestionDetailControls.tsx` (`ReportDialog`, `QuestionEditor`) | | 75–87 | ≤5 | ≤1 | | Thấp | |

### `features/studio/`

| Vị trí | Component | Dòng | Nhánh | Sâu | State | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|---|
| `studio/components/QuizBuilder.tsx:10` | `QuizBuilder` | 412 | 15 | 2 | **11 useState** | **Cao** | 11 state riêng lẻ cho một form |
| `studio/components/CourseWorkspace.tsx:176` | `CourseEditor` | 373 | 18 | 3 | 5 useState | **Cao** | Đã tách một lần ở Phase 4; phần còn lại vẫn có 6 handler cộng 2 modal |
| `studio/components/TutorAnalytics.tsx:14` | `TutorAnalytics` | 290 | 18 | 3 | | Trung bình | Chủ yếu là bảng và biểu đồ |
| `studio/TutorStudioPage.tsx:29` | `TutorStudioPage` (+ callback `tabs.map` :166) | 208 (+68) | 15 (+12) | 2–3 | | Trung bình | |
| `studio/components/QuestionBankWorkspace.tsx:193` / `:9` / `:91` | `QuestionEditor` / `QuestionBankWorkspace` / callback | 202 / 181 / 89 | 11 / 2 / 10 | 1–2 | | Trung bình | |
| `studio/components/LessonEditor.tsx:7`, `CourseDetailsSection.tsx:6`, `CreateCourseForm.tsx:7`, `course-draft.ts:81` (`reducer`) | | 72–176 | ≤8 | ≤2 | | Thấp | Form và JSX tách ra ở Phase 4; `reducer` là chuỗi `if` dễ đọc |

### `features/notifications/`, `features/assessment/`, `features/certificates/`

| Vị trí | Hàm hoặc component | Dòng | Nhánh | Sâu | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|
| `notifications/NotificationBell.tsx:187` | `NotificationBell` | 295 | 21 | 3 | Trung bình | 3 useQuery, 2 useMutation, 2 useEffect |
| `notifications/NotificationBell.tsx:86` / `:64` | `routeFor` / `iconFor` | 38 / 21 | **23** / 12 | 2 / 1 | Trung bình | Ngắn nhưng nhiều nhánh: ánh xạ loại thông báo thành đường dẫn |
| `assessment/AssessmentHistoryPage.tsx:31` | `AssessmentHistoryPage` | 226 | 14 | 3 | Trung bình | |
| `assessment/AssessmentPages.tsx:85` | `QuizAttemptPage` | 194 | 7 | 1 | Trung bình | |
| `assessment/ComprehensiveAttemptPage.tsx:97` / `:290` | `AssessmentForm` / `AssessmentResult` | 188 / 105 | 9 / 5 | 1–2 | Trung bình | |
| `assessment/ComprehensiveAssessmentCard.tsx:56` / `:164` | `AssessmentCard` / `AssessmentHistory` | 107 / 77 | 12 / 7 | 3–4 | Trung bình | |
| `assessment/RecommendationList.tsx:8`, `AssessmentPages.tsx:14` (`QuizzesPage`) | | 92, 71 | ≤4 | ≤2 | Thấp | |
| `certificates/MyCertificatesPage.tsx` (`CertificateCard`, `DownloadCertificate`, `Certificates`) | | 74–89 | ≤6 | ≤2 | Thấp | |

### `features/auth/`, gốc `src/`, `components/`, `utils/`

| Vị trí | Hàm hoặc component | Dòng | Nhánh | Sâu | Mức | Vì sao |
|---|---|---:|---:|---:|---|---|
| `auth.tsx:68` | `AuthProvider` (+ `useMemo` :173) | 195 (+76) | 0* | 0 | Trung bình | Toàn bộ logic phiên đăng nhập (đăng nhập, refresh, chống race giữa các phiên) nằm trong một provider |
| `api.ts:35` | `request` | 69 | 15 | 2 | Trung bình | Timeout, hủy request và map lỗi trong một hàm |
| `utils/multipartUpload.ts:30` | `uploadVideoMultipart` | 61 | 1 | 2 | Trung bình | Tuần tự |
| `features/auth/AuthPages.tsx` (`LoginPage`, `RegisterPage`, `ResetPasswordPage`, `ForgotPasswordPage`, `PasswordInput`, `VerifyEmailPage`, `GoogleCallbackPage`) | | 51–131 | ≤9 | ≤2 | Thấp | Các trang form; file 716 dòng là file duy nhất còn bị cảnh báo `max-lines` |
| `App.tsx:134` | `App` | 126 | 0 | 0 | Thấp | Khai báo route |
| `components/layout/AppShell.tsx:19` | `AppShell` | 170 | 6 | 1 | Thấp | Layout và điều hướng |
| `features/home/HomePage.tsx:16` | `HomePage` | 161 | 4 | 1 | Thấp | Nội dung tĩnh |

\* Số nhánh của hàm con được đo riêng, nên `AuthProvider` hiện 0 nhánh dù các callback bên trong của nó có logic.

---

## Danh sách mức Cao theo thứ tự gợi ý

Thứ tự này dựa trên mức độ khó đọc cộng với rủi ro nếu hiểu sai (tiền, đăng nhập, AI). Đây không phải đề xuất cách sửa.

**Backend:**
1. `learning-roadmap/services/learning-sources.service.ts:45` `forContext` (lồng 7 tầng)
2. `learning-roadmap/services/learning-assistant.ai.ts:271` `compose` (206 dòng, hai chế độ trong một hàm)
3. `courses/services/course-payment.service.ts:77` `checkout` (tiền, 22 nhánh)
4. `auth/services/google-auth.service.ts:73` `googleCallback` (đăng nhập, 25 nhánh)
5. `assessment/services/assessment-analytics.service.ts:196` `skillEstimates`
6. `recommendations/recommendation.service.ts:64` `forUser`
7. `courses/services/tutor-analytics.service.ts:132` `quizPerformance`
8. `notifications/services/notification-presenter.service.ts:86` `entityDetails`

**Frontend:**
1. `learning-advisor/LearningAdvisorPage.tsx:37` `AdvisorWorkspace` (553 dòng, 51 nhánh)
2. `admin/components/CourseManagement.tsx:55` `CourseManagement` (541 dòng, 12 state)
3. `courses/LearnCoursePage.tsx:30` `LearnCoursePage` (515 dòng)
4. `courses/CheckoutSuccessPage.tsx:18` `CheckoutSuccessPage` (lồng 8 tầng, liên quan thanh toán)
5. `profile/ProfilePage.tsx:74`, `community/QuestionDetailPage.tsx:53`, `studio/components/CourseWorkspace.tsx:176` (đã tách file ở Phase 4, nhưng component chính vẫn dài)
6. `studio/components/QuizBuilder.tsx:10`, `admin/components/UserManagement.tsx:47` (nhiều state riêng lẻ)
7. `courses/CourseStudentReviews.tsx:25`, `courses/CoursePages.tsx:222`, `community/CommunityPages.tsx:38` (JSX lồng 5–7 tầng)

## Hướng sửa theo từng folder

### Nguyên tắc chung

Áp dụng cho mọi mục bên dưới:

1. **Giữ nguyên hành vi.** Response, thông báo lỗi và thứ tự ghi dữ liệu không đổi.
2. **Có test trước khi sửa.** Chỗ nào chưa có test phủ từng nhánh thì viết test chụp lại hành vi cũ trước, như đã làm với `send()` ở Phase 5.
3. **Logic thuần ra khỏi service.** Logic không gọi DB hay mạng đưa vào `utils/` hoặc `domain/` để test riêng được. Service chỉ còn tải dữ liệu, gọi logic và lưu kết quả.
4. **Ưu tiên `return` sớm.** Thay cho `if/else` lồng nhau và biến kết quả bị gán ở nhiều chỗ.
5. **Không tách cho có.** Hàm dài vì dữ liệu hoặc khai báo (mức Thấp) thì để nguyên.

### Backend

#### `learning-roadmap/`

**`services/learning-sources.service.ts:45` `forContext`, mức Cao**
- **Vấn đề:** 7 tầng lồng nhau, biến `fallbackReason` bị gán ở 7 chỗ.
- **Hướng sửa:** tách phần tìm kiếm vector thành method `vectorScores(sources, query)`. Method này trả về đúng một trong hai: `{ scores }` hoặc `{ fallbackReason }`. Mỗi bước kiểm tra (gọi embed, vector hợp lệ, index đầy đủ, kết quả hợp lệ) `return` ngay khi gặp lỗi, nên không còn `else`. Khi đó `forContext()` chỉ còn: chọn query, gọi `vectorScores`, kiểm tra lại danh sách khóa học đã duyệt, rồi xếp hạng. Phần đổi mã lỗi của provider (`BUSY`, `INVALID_RESPONSE`) thành một hàm nhỏ.
- **Lưới an toàn:** `learning-sources.spec.ts`, `rag:phase2`, `rag:phase5`.

**`services/learning-assistant.ai.ts:271` `compose`, mức Cao**
- **Vấn đề:** cờ `roadmap` điều khiển hai chế độ trong một hàm 206 dòng.
- **Hướng sửa:** tách thành hai method `composeRoadmap()` và `composeAdvice()`. Phần dùng chung (gọi `provider.generate`, validate, và thử sửa một lần nếu sai) gom vào một hàm `generateValidated(messages, format, validate)`. JSON schema của từng chế độ, cùng closure `validate` 63 dòng, chuyển thành các hàm riêng đặt ở cấp module. Như vậy `LearningAssistantService` gọi thẳng method đúng chế độ, không còn truyền boolean.
- **Lưới an toàn:** `learning-assistant.ai.spec.ts`, `learning-assistant.send.spec.ts`, `rag:phase5`, `rag:phase5:integration`.

**Các mục Trung bình:**
- **`rankSources` (`utils/learning-sources.logic.ts:37`):** đưa ternary lọc lồng nhau ra một hàm `isRelevant(source, scores, queryTags)`, và callback 90 dòng thành `scoreSource()`.
- **`auditCourse` (`utils/catalog.ts:35`):** tách phần dựng `metadata` khỏi phần thu thập `issues`.
- **`reindex` (`services/course-index.service.ts:92`):** tách vòng embed và ghi theo lô ra một method riêng.
- **`learning-assistant.service.ts`:** vừa refactor xong, để nguyên.

#### `courses/`

**`services/course-payment.service.ts:77` `checkout`, mức Cao**
- **Vấn đề:** trộn bốn việc; liên quan tiền.
- **Hướng sửa:** tách theo đúng bốn việc:
  - `assertPayable(course, user)` kiểm tra khóa học, giá và phí;
  - `sepayCredentials()` đọc cấu hình, ném `SePayUnavailableException` nếu thiếu;
  - `findOrCreatePayment(course, userId)` lo phần upsert và xử lý trùng `checkoutKey`;
  - `ensureCheckoutUrl(payment, credentials)` giành quyền khởi tạo rồi gọi SePay.

  `checkout()` khi đó còn khoảng 15 dòng. Giữ nguyên thứ tự ghi DB và cơ chế giành quyền 15 giây.
- **Lưới an toàn:** `courses.payment*.spec.ts`, `test:integration` (bộ `courses.payment-transaction`).

**`services/tutor-analytics.service.ts:132` `quizPerformance`, mức Cao**
- **Vấn đề:** pipeline và vòng cộng dồn lồng 5 tầng.
- **Hướng sửa:**
  - Đưa pipeline ra hàm `latestAttemptPipeline(quizIds)`.
  - Đưa phần cộng dồn vào `Map` thành hàm thuần `accumulateScores(attempts, quizzes, tagById)`.
  - Thêm một helper `objectIdFields('$quizId', '$studentId')` để sinh điều kiện `$expr`/`$type`, vì điều kiện này đang lặp 12 lần trong file. Helper này cũng làm `overview()` và `completedByCourse()` ngắn lại.
- **Lưới an toàn:** `tutor-analytics.spec.ts`, `tutor-analytics.http.spec.ts`, `test:integration` (bộ `tutor-analytics`).

**Các mục Trung bình:**
- **`fulfilSePayIpn`:** tách `parsePaidIpn(body, secretHeader)` (kiểm tra chữ ký và parse 3 schema) khỏi phần transaction.
- **`learning.service.ts` `list`:** tách việc dựng filter tìm kiếm thành `catalogFilter(query)`, và phần lọc theo rating thành một method riêng.
- **`updateWatchTime`, `setLessonCompletion`:** đưa phần tính ngưỡng 80% và `completedAt` vào `utils/learning-progress.ts`, nơi đã có `summarizeLessonProgress`.
- **`tutor-analytics.overview`:** chuyển object rỗng 17 dòng thành hằng số `EMPTY_OVERVIEW`, và dùng `objectIdFields` ở trên.

#### `assessment/`

**`services/assessment-analytics.service.ts:196` `skillEstimates`, mức Cao**
- **Vấn đề:** callback 65 dòng, 16 nhánh, nằm trong biểu thức `return`.
- **Hướng sửa:** tách callback thành hàm thuần `presentTopicEstimate(topic, scanLimited)`, đặt trong `utils/provisional-skill-estimate.ts`, cạnh `calculateProvisionalSkillEstimate`. Khi đó `skillEstimates()` chỉ còn tải dữ liệu rồi map.
- **Lưới an toàn:** `assessment-analytics.spec.ts`, `provisional-skill-estimate.spec.ts`.

**Các mục Trung bình:**
- **`practiceQuizzes`:** tách vòng tải câu hỏi theo lô 500 thành `loadQuestionsInBatches(ids, session)`.
- **`comprehensive-assessment.submit`, `certificate.issueIfEligible`:** logic đang nằm trong callback transaction dài khoảng 70 dòng. Nên tách phần tính toán (chấm điểm, kiểm tra điều kiện cấp chứng chỉ) thành hàm thuần chạy trước, để transaction chỉ còn đọc và ghi.
- **`persistScoredAttempt`, `submit`, `createQuiz`:** dài nhưng tuần tự; chỉ tách khi đụng vào.

#### `auth/`

**`services/google-auth.service.ts:73` `googleCallback`, mức Cao**
- **Vấn đề:** một khối `try` khoảng 80 dòng, 25 nhánh.
- **Hướng sửa:** tách theo các bước của OAuth:
  - `verifyTransaction(cookie, state)` trả về transaction đã kiểm tra;
  - `exchangeCode(code)` trả về `id_token`;
  - `verifiedProfile(idToken, nonce)` trả về profile Google.

  Mỗi hàm ném `GoogleFlowError` với mã lỗi tương ứng. Khi đó `googleCallback()` chỉ còn khoảng 25 dòng: gọi lần lượt các bước, tìm hoặc tạo user, rồi redirect. Khối `catch` giữ nguyên.
- **Lưới an toàn:** `auth.security.spec.ts`, có sẵn nhiều case cho từng lỗi Google.

**Các mục Trung bình:**
- **`profileOverview`:** tách phần map từng enrolment thành `presentStudy(item, progress, courseProgress)`.
- **`resolveGoogleUser`:** tách ba trường hợp (đã liên kết, trùng email, user mới) thành ba method nhỏ.

#### `recommendations/`, `notifications/`, các folder khác

- **`recommendations/recommendation.service.ts:64` `forUser`, mức Cao:** `recommendation.logic.ts` đã có `scoreRecommendation`, `levelFit` và `assessmentGapFromAttempts`. Nên chuyển phần dựng `RecommendationInputs` cho từng khóa học (callback 67 dòng) vào đó thành hàm thuần `recommendationInputs(course, signals)`. Service khi đó chỉ còn tải dữ liệu rồi sắp xếp. **Lưới an toàn:** `recommendation.service.spec.ts`, `recommendation.logic.spec.ts`.
- **`notifications/services/notification-presenter.service.ts:86` `entityDetails`, mức Cao:** thay ba khối gần giống nhau cho question, course và quiz bằng một bảng cấu hình `{ entityType: { load, isAvailable } }` cùng một vòng lặp chung. **Lưới an toàn:** `notifications.delivery.spec.ts`.
- **`community.service.feed`, `global-exception.filter.payload`:** ngắn nhưng nhiều nhánh. Có thể đổi chuỗi `if` thành bảng ánh xạ nếu phải sửa; chưa gấp.
- **`seed.ts`, migration, `certificate-pdf.ts`, `config.ts`:** để nguyên.

### Frontend

#### `features/learning-advisor/`

**`LearningAdvisorPage.tsx:37` `AdvisorWorkspace`, mức Cao (553 dòng, 51 nhánh)**
- **Hướng sửa:** tách theo vùng giao diện:
  - `ChatTranscript`: danh sách tin nhắn, nút tải thêm, trạng thái rỗng;
  - `ChatMessage`: một tin nhắn cùng các nhãn `RULE_BASED`, đề xuất mục tiêu, đề xuất roadmap;
  - `ChatComposer`: ô nhập và nút gửi;
  - `GoalPanel`: phần mục tiêu đang chờ xác nhận;
  - `ClearChatDialog`: hộp thoại xóa lịch sử.

  Ternary 3 tầng cho loading, lỗi và dữ liệu đổi thành `return` sớm ở đầu component. Component chính khi đó còn khoảng 150 dòng.

#### `features/courses/`

- **`LearnCoursePage.tsx:30`, mức Cao:**
  - Tách `saveProgress` và các ref đi kèm thành hook `useLessonProgressSync(courseId)`.
  - Đưa phép tính ngưỡng (10 giây, 80%) thành hàm thuần `shouldSendProgress(...)`, có test riêng.
  - Phần trình phát video và danh sách bài học tách thành 2 component.
- **`CheckoutSuccessPage.tsx:18`, mức Cao:** gom các cờ `paid`, `pending`, `cancelled`, `cancelUnconfirmed`… thành một hàm thuần `checkoutView(status, cancellation, outcome)`. Hàm này trả về một trạng thái duy nhất, ví dụ `'paid' | 'cancelled' | 'resume' | 'verifying' | 'error'`, kèm tiêu đề và thông báo. JSX khi đó chỉ cần hiển thị theo trạng thái đó, không còn ternary lồng 8 tầng. Nên viết test riêng cho `checkoutView`, vì đây là màn hình thanh toán.
- **`CourseStudentReviews.tsx:25`, mức Cao:** chuỗi 6 nhánh (`authLoading`, `!user`, đang tải, lỗi, đã có đánh giá, đủ điều kiện) tách thành component `OwnReviewPanel` dùng `return` sớm.
- **`CoursePages.tsx:222` `CourseDetailPage` + `enrol`, mức Cao:** tách `enrol` thành `enrolFree()` và `startCheckout()`. Danh sách cache cần invalidate sau khi enrol dùng chung với `learning-data.ts` (Phase 4).
- **Các mục Trung bình (`LearningSkillEstimates`, `CoursesPage`, `LearningCourses`…):** chỉ tách khi đụng vào. `TopicProgressGuidance` (18 nhánh) nên được ưu tiên trước.

#### `features/admin/`

- **`components/CourseManagement.tsx:55`, mức Cao (12 useState):**
  - Bốn state bộ lọc (`status`, `searchDraft`, `search`, `page`) cũng lặp lại y hệt trong `UserManagement`. Gom chúng thành hook `useListFilters()`; có thể học cách `hooks/useSearchFilters.ts` đang lưu bộ lọc trên URL.
  - State của hai hộp thoại (`confirmation`, `note`, `revokeAccess`, và `feeCourse`, `feePercent`) chuyển vào component `ModerationDialog` và `PlatformFeeDialog`, để mỗi hộp thoại tự giữ state của mình.
  - Callback 158 dòng cho từng dòng bảng tách thành component `CourseRow`.
- **`components/UserManagement.tsx:47`, mức Cao:** dùng chung `useListFilters()`; callback dòng tách thành `UserRow`, hộp thoại xác nhận tách thành `StatusDialog`.
- **`AdminPage.tsx:29`:** mỗi tab là một component riêng.

#### `features/profile/`, `features/community/`

- **`profile/ProfilePage.tsx:74`, mức Cao:**
  - Tách `SubjectsSection` (khối chọn môn học, đang dùng state `followed`).
  - Gom các handler lưu (`saveAcademicProfile`, `saveSubjects`, `uploadAvatar`, `clearData`) vào hook `useProfileActions()`. Hook trả về `saving`/`error`/`message` dùng chung, giống helper `run()` trong `CourseEditor`.
  - Gộp phần avatar với `ProfileAvatarRemoval`, như plan Phase 4 dự định nhưng chưa làm.
- **`community/QuestionDetailPage.tsx:53`, mức Cao:**
  - Tách mutation vote (đang cập nhật cache trước khi server trả lời) thành hook `useQuestionVotes(id)`.
  - Tách ô trả lời thành `AnswerComposer`.
  - Hai modal báo cáo và xóa đã nằm trong `QuestionDetailControls`, chỉ cần chuyển state của chúng vào theo.
- **`community/CommunityPages.tsx:38` `QuestionsPage`, mức Cao:** tách thanh lọc thành `QuestionFilters`, danh sách và tải thêm thành `QuestionFeed`. Các điều kiện hiển thị lồng 5 tầng đổi thành `return` sớm.

#### `features/studio/`

- **`components/QuizBuilder.tsx:10`, mức Cao (11 useState):**
  - Các field của form (`title`, `courseId`, `questionIds`, `tagIds`) gom vào một `useReducer` hoặc một object state, giống `course-draft.ts`.
  - `message`/`error`/`busy` dùng helper `run()` giống `CourseEditor`.
  - Phần lưu trữ quiz (`archiving`, `archiveError`, `confirmation`) tách thành component `ArchiveQuizDialog`.
- **`components/CourseWorkspace.tsx:176` `CourseEditor`, mức Cao:** tách hai modal (xóa module/lesson, xóa video) thành `CurriculumRemovalDialog` và `VideoRemovalDialog`, và phần curriculum (danh sách module) thành `CurriculumSection`. Component chính khi đó còn khoảng 200 dòng.
- **Các mục Trung bình (`TutorAnalytics`, `TutorStudioPage`, `QuestionBankWorkspace`):** chỉ tách khi đụng vào.

#### `features/notifications/`, `features/assessment/`, `features/auth/`, gốc `src/`

- **`NotificationBell.tsx` `routeFor` (23 nhánh) và `iconFor`:** đổi thành bảng tra cứu `Record<NotificationType, …>`. TypeScript sẽ báo lỗi nếu thiếu một loại thông báo.
- **`auth.tsx` `AuthProvider`:** tách phần lưu và khôi phục session (`captureSession`, `profileRevision`) thành hook `useSessionGuard()`. Chưa gấp, vì logic chống race đang đúng và đã có `auth.spec.tsx`.
- **`api.ts` `request`:** tách việc map lỗi thành `toApiError(response, payload)`.
- **`features/auth/AuthPages.tsx` (716 dòng, file duy nhất còn bị lint cảnh báo):** tách mỗi trang thành một file trong `features/auth/pages/`. Thao tác này thuần cơ học và gỡ được cảnh báo `max-lines`.
- **`features/assessment/`:** các mục Trung bình, chỉ tách khi đụng vào.

### Thứ tự đề xuất

| Đợt | Nội dung | Lý do |
|---|---|---|
| 1 | `forContext`, `checkoutView` (`CheckoutSuccessPage`), `routeFor`/`iconFor` | Tách xong là xóa được nhiều nhánh, rủi ro thấp, dễ viết test |
| 2 | `googleCallback`, `checkout` | Đăng nhập và tiền; đã có spec cùng integration test làm lưới an toàn |
| 3 | `compose`, `skillEstimates`, `recommendation.forUser`, `entityDetails`, `quizPerformance` | Logic nghiệp vụ, tách thành hàm thuần |
| 4 | `AdvisorWorkspace`, `CourseManagement` cùng `UserManagement` (`useListFilters`), `QuizBuilder`, `LearnCoursePage` | Các component lớn nhất của web |
| 5 | `ProfilePage`, `QuestionDetailPage`, `CourseEditor`, `QuestionsPage`, `CourseStudentReviews`, `AuthPages` | Đã tách một phần ở Phase 4, làm tiếp |

## Giới hạn

- Số dòng tính cả comment và dòng trống bên trong hàm.
- Chỉ các mục mức **Cao** được đọc kỹ. Mức Trung bình và Thấp được xếp theo số đo cộng đọc lướt, nên vài mục có thể lệch một bậc.
- Không đo độ phức tạp của kiểu dữ liệu hay của các query Mongo.
