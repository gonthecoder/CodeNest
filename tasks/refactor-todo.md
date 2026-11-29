# Todo: refactor chất lượng code

Chi tiết từng task ở `tasks/refactor-plan.md`. Chỉ bắt đầu sau khi plan access policy (`tasks/todo.md`) đã merge.

## Phase 1: Lưới an toàn và nền tảng
- [x] Task 1: script `test:integration` chạy cả 4 integration test (đã pass trên replica set local, 2026-11-17)
- [x] Task 2: helper `isDuplicateKeyError` thay 7 chỗ
- [x] Task 3: type Mongoose (timestamps, `CourseRecord`, populate có type), bỏ `as unknown as`
- [x] Task 4: đổi tên `courses.service.ts` thành `learning.service.ts`
- [x] Task 5: notification best-effort tại service, xóa 5 wrapper catch
- [x] Checkpoint 1: spec API, typecheck, lint, test:integration pass; commit 729f32f

## Phase 2: Vòng đời khóa học
- [x] Task 6: `COURSE_STATUSES` là nguồn duy nhất
- [x] Task 7: bảng chuyển trạng thái `course-lifecycle.ts`
- [x] Task 8: quy tắc truy cập: không tách, chỉ sửa comment sai (lý do trong plan)
- [x] Checkpoint 2: spec API, lint, integration pass; commit ae4ff72 (e2e chưa chạy: API .env trỏ Atlas thật)

## Phase 3: Tách AuthService
- [x] Task 9: `ProfileService`
- [x] Task 10: gom avatar vào `AvatarService`
- [x] Task 11: `LearningDataService`, bảng scope (giữ kiểm tra scope trong service, không dùng `ParseEnumPipe`)
- [x] Task 12: `GoogleAuthService`
- [x] Checkpoint 3: spec API, lint, module-wiring, integration pass; commit a17ddc8 (e2e chưa chạy: Atlas)

## Phase 4: Frontend
- [x] Task 13: factory `queryKeys.ts`: không làm riêng, gộp vào Task 14 (lý do trong plan)
- [x] Task 14: `learning-data.ts`: bảng scope và reset cache dùng chung
- [x] Task 15: CourseWorkspace tách 4 file, helper `run()` (không dùng `useMutation`)
- [x] Task 16: ProfilePage tách `ProfileSections` và `PublicProfilePage` (1266 → 564 dòng)
- [x] Task 17: QuestionDetailPage tách `QuestionThread` và `QuestionDetailControls` (1120 → 519 dòng), giữ `action()`
- [x] Task 18: chuyển `CheckoutSuccessPage` sang `features/courses`
- [x] Checkpoint 4: vitest (270), typecheck, lint, build pass; `max-lines` warn 600 bật, chỉ `AuthPages` còn cảnh báo; commit 6c12476 (e2e chưa chạy)

## Phase 5: Learning assistant
- [x] Task 19: characterization test cho mọi nhánh của `send()`
- [x] Task 20: tách `send()` thành handler theo intent, bỏ `forceRoadmap`
- [x] Checkpoint 5: 940 test API, lint, typecheck pass (rag:phase5:integration chưa chạy: cần Ollama)

## Phase 6: Contract chung
- [x] Task 21: `packages/contracts`: quyết định không làm (lý do trong plan và docs/REFACTOR-REPORT.md)
- [x] Checkpoint cuối: typecheck, lint, build toàn repo; 940 test API, 270 test web; e2e và RAG/Ollama chưa chạy
