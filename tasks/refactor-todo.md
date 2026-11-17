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
- [ ] Checkpoint 3: spec API, lint, module-wiring, integration pass (xong); e2e chưa chạy (Atlas); commit (chưa)

## Phase 4: Frontend
- [ ] Task 13: factory `queryKeys.ts`
- [ ] Task 14: `invalidateLearnerData` theo bảng scope
- [ ] Task 15: `useNotice`; CourseWorkspace dùng `useMutation` và tách file
- [ ] Task 16: ProfilePage dùng `useMutation` và tách file
- [ ] Task 17: QuestionDetailPage bỏ `action()` tự viết và tách file
- [ ] Task 18: chuyển `CheckoutSuccessPage` ra khỏi AuthPages
- [ ] Checkpoint 4: vitest, typecheck, e2e; không `.tsx` nào vượt 1000 dòng; bật `max-lines` warn 600 trong `apps/web/eslint.config.js`

## Phase 5: Learning assistant
- [ ] Task 19: characterization test cho mọi nhánh của `send()`
- [ ] Task 20: tách `send()` thành handler theo intent, bỏ `forceRoadmap`
- [ ] Checkpoint 5: spec API; rag:phase5:integration nếu có Ollama

## Phase 6: Contract chung
- [ ] Task 21: `packages/contracts` (type và constant)
- [ ] Checkpoint cuối: test, typecheck, build, integration, e2e, chạy thử thủ công trên local
