# Báo cáo refactor đợt 3

Ngày: 2026-11-18. Nhánh `refactor/code-quality`. Đợt 3 theo [LONG-CODE-AUDIT.md](LONG-CODE-AUDIT.md): logic nghiệp vụ, chủ yếu tách thành hàm thuần.

**Trạng thái: đã xong và đã kiểm chứng, chưa commit, đang chờ duyệt.** Đợt 4 (các component lớn của web) chỉ bắt đầu sau khi bạn duyệt báo cáo này.

## Kết quả đo

Đo bằng cùng script TypeScript AST dùng trong bản rà soát. Cột "Trước" là số đo trong bản rà soát; "(+callback …)" là phần hàm con lồng bên trong.

| Hàm | Trước (dòng / nhánh / sâu) | Sau (dòng / nhánh / sâu) |
|---|---|---|
| `learning-roadmap/services/learning-assistant.ai.ts` `compose` | **206** / 17 / 3 | 29 / 1 / 1 |
| ↳ (mới) `generateValidated` / `validateRoadmap` / `validateAdvice` | | 38 / 4 / 2 · 43 / 3 / 1 · 20 / 2 / 1 |
| ↳ (mới) `roadmapFormat` / `adviceFormat` | | 18 / 0 / 0 · 28 / 0 / 0 |
| `assessment/services/assessment-analytics.service.ts` `skillEstimates` | 91 (+callback 65 / **16**) / 3 | 35 / 2 / 1 |
| ↳ (mới) `presentTopicEstimate` / `pickPracticeQuizzes` | | 37 / 9 / 2 · 31 / 7 / 3 |
| `recommendations/recommendation.service.ts` `forUser` | 126 (+callback 67 / 7) / 2 | 69 / 2 / 1 |
| ↳ (mới) `recommendation.logic.ts` `scoreCandidate` | | 62 / 7 / 2 |
| `notifications/services/notification-presenter.service.ts` `entityDetails` | 85 / 12 / 4 | 39 / 5 / 2 |
| ↳ (mới) `loadEntities` | | 20 / 3 / 1 |
| `courses/services/tutor-analytics.service.ts` `quizPerformance` | 112 / 6 / 5 | 54 / 4 / 5 |

Kích thước file: `recommendation.service.ts` giảm từ 190 xuống 112 dòng. `learning-assistant.ai.ts` tăng vì phần cấu hình riêng của từng chế độ giờ nằm ở cấp module, dưới dạng hằng số và hàm nhỏ.

## Từng thay đổi

### 1. `compose` (AI soạn câu trả lời và roadmap)

**Trước:** một cờ `roadmap` điều khiển cả JSON schema, system prompt, cách validate và lời nhắc sửa, trong một hàm 206 dòng có một closure `validate` dài 63 dòng.

**Sau:** mỗi chế độ có phần riêng ở cấp module: `roadmapFormat`/`adviceFormat`, `ROADMAP_SYSTEM`/`adviceSystem()`, `ROADMAP_REPAIR`/`adviceRepair()`, và `validateRoadmap()`/`validateAdvice()`. Phần dùng chung (dựng message, giới hạn 12000 ký tự, timeout 90 giây chung cho hai lần gọi, sửa một lần) gom vào `generateValidated()`. `compose()` chỉ còn chọn bộ cấu hình theo chế độ.

**Prompt giữ nguyên từng ký tự:** script chép các đoạn prompt thẳng từ file cũ, không gõ lại. Một test tạm thời đã chạy **cả code cũ lẫn code mới** với cùng input trên 5 trường hợp: roadmap với 0 và 2 lần làm bài; advice với 0, 1 và 2 lần làm bài. 4 trường hợp đi qua nhánh sửa. Test so sánh **mọi message, schema và kết quả gửi cho model**: cả 5 giống hệt nhau. Test tạm thời này đã được xóa sau khi chạy.

**Khác plan:** `compose(…, roadmap)` vẫn nhận boolean ở API công khai. Đổi sang hai method công khai sẽ buộc phải sửa phần kỳ vọng của `learning-assistant.send.spec.ts` (spec này kiểm tra tham số `roadmap`) và 10 lời gọi trong `learning-assistant.ai.spec.ts`. Nhánh rẽ theo chế độ giờ chỉ còn một chỗ, ngay đầu hàm.

### 2. `skillEstimates` (ước lượng kỹ năng)

**Trước:** một callback 65 dòng với 16 nhánh nằm trong biểu thức `return`.

**Sau:** hàm thuần `presentTopicEstimate(topicId, topic, scanLimited)` trong `utils/provisional-skill-estimate.ts`, cạnh `calculateProvisionalSkillEstimate`. Vòng chọn quiz luyện tập tách thành `pickPracticeQuizzes()`. `skillEstimates()` chỉ còn tải dữ liệu, gọi hàm thuần và sắp xếp.

### 3. `recommendation.forUser` (gợi ý khóa học)

**Trước:** tải dữ liệu và chấm điểm trộn lẫn; phần chấm điểm là một callback 67 dòng dùng hai helper private của service.

**Sau:** hàm thuần `scoreCandidate(course, signals)` trong `recommendation.logic.ts`, nơi đã có `scoreRecommendation`, `levelFit` và `assessmentGapFromAttempts`. Hai helper `refId` và `tagScoreEntries` chuyển theo. Service chỉ còn tải dữ liệu, chấm điểm, sắp xếp và trình bày.

**Rút gọn thêm:** biến `relevantScores` tính trung bình điểm nhưng chỉ được dùng để kiểm tra `.length`. Mình thay nó bằng `hasAssessmentEvidence`, một phép `some()` cho cùng kết quả; snapshot xác nhận output không đổi.

### 4. `entityDetails` (nhãn và trạng thái của thông báo)

**Trước:** cùng một khối code lặp lại 3 lần cho question, course và quiz, cộng với một vòng lặp riêng cho payment và recommendation.

**Sau:** `loadEntities(type, ids)` gom ba truy vấn; khi không có id thì không gửi truy vấn, như cũ. Phần còn lại là **một vòng lặp** qua các notification. Quy tắc riêng cho khóa học được đặt tên `courseIsAvailable(type, status)`. Thêm hằng `ALWAYS_AVAILABLE` cho system, payment và recommendation.

### 5. `quizPerformance` và `fieldTypes()` (thống kê cho tutor)

**Trước:** pipeline và vòng cộng dồn lồng 5 tầng; điều kiện `$type: 'objectId'` được viết tay ở 6 chỗ trong file.

**Sau:**
- Pipeline tách thành `latestAttemptsPipeline(quizIds)`.
- Hai khối cộng dồn giống hệt nhau gom vào `addScore()`.
- `fieldTypes({ quizId: 'objectId', … })` sinh điều kiện `$expr` cho cả 6 chỗ, nên `overview()` và `completedByCourse()` cũng ngắn lại. Helper giữ đúng dạng cũ: một field thì dùng `$eq`, nhiều field thì dùng `$and` theo đúng thứ tự, vì spec so khớp chính xác các filter này.

**Còn lại:** độ sâu vẫn là 5, vì vòng đọc cursor cần `try`/`for await`/`for`. Nếu tách tiếp thì phải đưa cursor vào một hàm riêng mà không làm code gọn hơn, nên mình dừng ở đây.

**Một lỗi giữa chừng, đã sửa:** script thay `fieldTypes` lúc đầu bắt nhầm một khối `$expr` trong `enrolledLearners` (dạng so sánh hai field, không phải `$type`). Mình đã khôi phục đúng khối gốc; diff cuối cùng không còn đụng tới khối đó.

## Test

| | Trước | Sau |
|---|---:|---:|
| Test API (Jest) | 974 | 979 |
| Snapshot API | 29 | 34 |
| Test web (Vitest) | 317 | 317 |

**Test mới, tất cả đều được viết và chạy pass trên code cũ trước khi sửa:**
- **[skill-estimates.characterization.spec.ts](../apps/api/src/assessment/skill-estimates.characterization.spec.ts), 2 snapshot.** Trước đợt này, không test nào gọi trực tiếp `skillEstimates`. Fixture gồm 4 chủ đề với đủ các tình huống: đủ bằng chứng và có hai quiz, quá ít câu trả lời, không có bài luyện tập, và quét bị giới hạn. Output có các quiz gợi ý khác nhau, một chủ đề được ước lượng mức beginner, và các chủ đề chưa đủ dữ liệu.
- **[recommendation.characterization.spec.ts](../apps/api/src/recommendations/recommendation.characterization.spec.ts), 3 snapshot**, cho learner ở mức beginner, intermediate và advanced. Fixture gồm 6 khóa học, điểm lưu cả dạng `Map` lẫn object, và tiến độ có giá trị `NaN`. Output có nhiều mức điểm và mức tương tác khác nhau.

**Spec có sẵn dùng làm lưới an toàn**, đều pass mà không phải sửa:
- `notifications.delivery.spec.ts` cho `entityDetails`;
- `tutor-analytics.spec.ts` (so khớp chính xác filter) cho `quizPerformance`;
- `learning-assistant.ai.spec.ts` (33 test) và `learning-assistant.send.spec.ts` cho `compose`.

**Không có test cũ nào bị sửa.**

## Kiểm chứng

| Hạng mục | Kết quả |
|---|---|
| `pnpm -r typecheck` | pass |
| `pnpm -r lint` | 0 lỗi; 1 cảnh báo cũ (`AuthPages`) |
| Jest API | 78 suite, 979 test, 34 snapshot pass |
| Vitest web | 33 file, 317 test pass |
| `pnpm -r build` | pass |
| `test:integration` (MongoDB 8.2 local, đã xóa sau khi chạy) | 4/4 pass, trong đó `tutor-analytics` chạy pipeline thật |
| `check-rag-phase6-local --live` (Ollama thật) | 8/8 pass |
| `rag:phase5` (Ollama thật, Atlas chỉ đọc) | 14/15, case `javascript-zero` lỗi (xem dưới) |

**Về `javascript-zero`:** với code mới, case này lỗi 3 lần liên tiếp. Để chắc chắn lỗi không do refactor, mình **tạm đặt lại `learning-assistant.ai.ts` bản cũ** (bản đã commit) và chạy `rag:phase5` hai lần: **code cũ cũng lỗi 2/2**, cùng case, cùng thông báo `INVALID_AI_RESPONSE`. Sau đó mình khôi phục bản mới. Kết hợp với test tạm thời cho thấy request gửi cho model giống hệt nhau, có thể kết luận đây là model đang sinh câu trả lời không qua được bộ kiểm tra. Ở các lần chạy trước, case này cũng dao động giữa pass và fail. Phần tìm kiếm vẫn chạy đúng (`vectorFallbacks` = 0).

**Chưa chạy:**
- **`rag:phase3`/`rag:phase4`/`rag:phase5:integration`:** cả ba tạo database tạm trên Atlas. Lần cho phép trước chỉ áp dụng cho lần chạy đó, nên mình không tự chạy lại.
- **E2E:** chưa chạy, vì `.env` của API trỏ vào Atlas thật.

## File thay đổi

| File | Thay đổi |
|---|---|
| `apps/api/src/learning-roadmap/services/learning-assistant.ai.ts` | `compose` tách theo chế độ cộng `generateValidated` |
| `apps/api/src/assessment/services/assessment-analytics.service.ts` | `skillEstimates` gọi `presentTopicEstimate` |
| `apps/api/src/assessment/utils/provisional-skill-estimate.ts` | Thêm `presentTopicEstimate`, `pickPracticeQuizzes`, type `TopicEvidence` |
| `apps/api/src/recommendations/recommendation.service.ts` | `forUser` gọi `scoreCandidate`; bỏ 2 helper private |
| `apps/api/src/recommendations/recommendation.logic.ts` | Thêm `scoreCandidate`, `refId`, `tagScoreEntries`, type `RecommendationSignals` |
| `apps/api/src/notifications/services/notification-presenter.service.ts` | `entityDetails` một vòng lặp; thêm `loadEntities`, `courseIsAvailable` |
| `apps/api/src/courses/services/tutor-analytics.service.ts` | Thêm `fieldTypes` (6 chỗ), `latestAttemptsPipeline`, `addScore` |
| `apps/api/src/assessment/skill-estimates.characterization.spec.ts` (mới) + snapshot | 2 test |
| `apps/api/src/recommendations/recommendation.characterization.spec.ts` (mới) + snapshot | 3 test |

## Đợt 4 (chờ duyệt)

Các component lớn nhất của web: `AdvisorWorkspace`, `CourseManagement` cùng `UserManagement` (hook `useListFilters`), `QuizBuilder`, `LearnCoursePage`. Hướng sửa có trong [LONG-CODE-AUDIT.md](LONG-CODE-AUDIT.md#hướng-sửa-theo-từng-folder).
