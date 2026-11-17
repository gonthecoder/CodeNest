# Plan: Hoàn thiện chính sách quyền truy cập khóa học (hidden / revoked)

## Context
Hai commit đã push (`c0cde1a`, `2133273`) chuyển projection công khai sang danh sách cho phép, thêm cờ `accessRevoked`, và dùng một quy tắc truy cập chung (`hasCourseAccess`) cho `/learn` và `/video-url`.
Review cuối cho thấy còn việc dở. Khi khám phá thêm, tôi tìm thấy **một khoảng hở mới do chính thay đổi trước gây ra** (Task 1). Plan này xử lý toàn bộ, theo thứ tự phụ thuộc.

Quyết định đã chốt với bạn:
- Khóa bị thu hồi quyền bị **ẩn khỏi `/enrolments`** (không hiện nhãn).
- Tutor tự unpublish và chính sách xóa khóa: **chỉ viết spec**, chưa code.
- Đã chốt trước đó: chỉ dùng cờ `accessRevoked`, giữ nguyên status `hidden`.

Khi bắt đầu thực thi, bước đầu tiên là chép plan này vào `tasks/plan.md` và danh sách task vào `tasks/todo.md` (thư mục `tasks/` hiện trống, không ghi đè gì).

## Quy tắc truy cập mục tiêu (một nơi duy nhất)
Chủ khóa: luôn được. Học viên đã enrol: được, **trừ khi `accessRevoked`**. Áp dụng cho `/learn`, `/video-url`, tiến độ học và danh sách enrolment.

## Phase 1: Làm cho nhất quán (sửa hệ quả của thay đổi trước)

### Task 1: Tiến độ học theo cùng quy tắc truy cập  [S, ưu tiên cao]
**Vấn đề:** `learning-progress.service.ts:53-56` (`accessibleCourse`) chỉ cho khóa `published`, và `:314` lọc `status: 'published'`. Học viên đã enrol vào khóa `hidden` giờ vào được `/learn` nhưng bấm hoàn thành bài hoặc xem tiến độ sẽ bị 404, và khóa biến mất khỏi danh sách tiến độ.
**Việc:** bỏ lọc `status: 'published'`; chặn khi `accessRevoked` (404); `populate match` đổi thành `{ accessRevoked: { $ne: true } }`.
**Acceptance:**
- [ ] Học viên enrol vào khóa `hidden` / `pending_review` vẫn đánh dấu hoàn thành bài và thấy tiến độ.
- [ ] Khóa `accessRevoked` trả 404 ở thao tác tiến độ và không hiện trong danh sách tiến độ.
- [ ] Học viên chưa enrol vẫn 403.
**Verify:** `npx jest src/courses` (spec tiến độ) pass; thêm test cho hidden và revoked.
**Files:** `learning-progress.service.ts`, spec tiến độ tương ứng. **Phụ thuộc:** không.
**Kiểm tra thêm khi làm:** `certificates` (`issueIfEligible`) có lọc `status` không; nếu có, áp cùng quy tắc.

### Task 2: Ẩn khóa bị thu hồi khỏi `/enrolments`  [S]
**Việc:** trong `listEnrolments` (`enrolment.service.ts`) populate thêm `accessRevoked` vào `select`, bỏ qua mục có cờ này, và **không trả** trường này ra response.
**Acceptance:**
- [ ] Khóa revoked không xuất hiện trong `/enrolments`; khóa hidden thường vẫn xuất hiện.
- [ ] Response không chứa `accessRevoked`.
**Verify:** cập nhật kỳ vọng `select` trong `courses.enrolment-access.spec.ts`; thêm test; `npx jest src/courses`.
**Files:** `enrolment.service.ts`, `courses.enrolment-access.spec.ts`. **Phụ thuộc:** không.

### Checkpoint 1
- [ ] `npx jest` toàn bộ API pass, `tsc --noEmit` sạch.
- [ ] Commit + push (commit riêng: "Apply the shared access rule to learning progress and enrolments").

## Phase 2: Quy trình thu hồi cho admin

### Task 3: Cho phép leo thang từ hidden sang thu hồi  [XS]
**Việc:** `admin-courses.service.ts` `assertTransition`: cho `hide` khi status là `published` **hoặc** `hidden` (đổi thông báo lỗi tương ứng). Gọi `hide` lại trên khóa `hidden` với `revokeAccess` true/false chỉ cập nhật cờ (cũng cho phép bỏ thu hồi) và cập nhật `reviewNote`.
**Acceptance:**
- [ ] `hidden` + `hide` + `revokeAccess: true` → `accessRevoked = true`.
- [ ] `hidden` + `hide` không cờ → `accessRevoked = false`.
- [ ] `draft`/`pending_review`/`rejected` vẫn không hide được.
**Verify:** `npx jest src/admin`; cập nhật test dùng thông báo lỗi cũ (grep `Only a published course can be hidden` chỉ có ở service, kiểm tra spec).
**Files:** `admin-courses.service.ts`, `admin.courses.spec.ts`. **Phụ thuộc:** không.
**Lưu ý:** gọi lại sẽ gửi thông báo "Your course was hidden" cho tutor lần nữa. Chấp nhận, vì lý do thu hồi mới cần được tutor biết.

### Task 4: Giao diện admin cho thu hồi quyền  [M]
**Việc (`CourseManagement.tsx`):**
- Modal Hide có ô chọn "Thu hồi quyền của học viên đã enrol" (mặc định tắt, kèm một câu giải thích hệ quả), gửi `revokeAccess` trong body PATCH (dòng ~103).
- Khóa `hidden`: thêm nút "Revoke learner access" mở cùng modal với ô đã chọn.
- Hiện nhãn "Learner access revoked" khi `course.accessRevoked`.
- Thêm `accessRevoked?: boolean` vào kiểu `Course` (`types/models.ts`); API admin list đã trả đủ trường (dùng `.lean()`).
**Acceptance:**
- [ ] Hide không tick: body không có hoặc `revokeAccess: false`.
- [ ] Hide có tick, và nút trên khóa hidden: body `revokeAccess: true`.
- [ ] Nhãn hiện đúng, nút Revoke ẩn khi đã thu hồi.
**Verify:** `npx vitest run src/features/admin`; `tsc --noEmit` ở web; xem trên trình duyệt (preview) màn hình admin.
**Files:** `CourseManagement.tsx`, `CourseManagement.spec.tsx`, `types/models.ts`. **Phụ thuộc:** Task 3.

### Checkpoint 2
- [ ] Test API + web liên quan pass; commit + push.

## Phase 3: Kiểm chứng và dọn dữ liệu

### Task 5: Chạy script tích hợp với MongoDB thật  [S]
Máy có Docker (chưa có `mongod`). Dựng replica set một node trên cổng riêng để không đụng DB dev:
```
docker run -d --name codenest-rs -p 27117:27117 mongo:7 mongod --replSet rs0 --port 27117 --bind_ip_all
docker exec codenest-rs mongosh --port 27117 --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:27117'}]})"
COURSE_SECURITY_TEST_MONGODB_URI=mongodb://127.0.0.1:27117/codenest_test_course_security?replicaSet=rs0 pnpm --filter @codenest/api test:course-security
docker rm -f codenest-rs
```
**Việc:** trước khi chạy, mở rộng script với fixture khóa revoked: không có trong `/enrolments`, `/learn` 404, `/video-url` 404, thao tác tiến độ 404. Sửa lỗi nếu script lộ lỗi (nó chưa từng chạy thật). Thêm một mục ngắn vào `docs/TESTING.md` (đã có mẫu cho các script tích hợp khác).
**Acceptance:**
- [ ] Script in dòng `PASS ...` và database tạm bị xóa.
- [ ] `docs/TESTING.md` có lệnh chạy.
**Cần bạn đồng ý lúc chạy:** tải image `mongo:7` (vài trăm MB) và chạy container. **Phụ thuộc:** Task 1, 2 (để script phủ hết).

### Task 6: Rà các khóa `hidden` đang có  [XS, thao tác thủ công, không code]
Admin lọc trạng thái `hidden` trong màn hình quản lý khóa (đã có bộ lọc), đọc `reviewNote`, khóa nào ẩn vì vi phạm/bảo mật thì dùng nút Revoke (Task 3 + 4). Mặc định các khóa cũ **giữ quyền** cho học viên.
**Acceptance:** danh sách `hidden` đã được xem xét; khóa vi phạm đã có `accessRevoked`. **Phụ thuộc:** Task 4, và phải làm trên database thật của bạn (tôi không có quyền truy cập).

### Task 7: Viết spec chính sách cho tutor unpublish và xóa khóa  [XS, chỉ tài liệu]
Một file `docs/COURSE-VISIBILITY-POLICY.md` ghi: bảng chính sách bạn đã đề xuất (ai ẩn, học viên cũ giữ hay mất quyền), câu hỏi còn mở (hoàn tiền khi thu hồi, xử lý chứng chỉ đã cấp, xóa vĩnh viễn so với lưu trữ, thông báo cho học viên), và trạng thái hiện tại của code. **Không code.**
**Acceptance:** tài liệu có bảng chính sách, danh sách câu hỏi mở, và liên kết tới quy tắc `hasCourseAccess`. **Phụ thuộc:** không.

### Checkpoint cuối
- [ ] `npx jest` (API) + `npx vitest run` (web) + `tsc` hai phía + `eslint` pass.
- [ ] `test:course-security` PASS trên MongoDB thật.
- [ ] Push; hỏi bạn có muốn tạo PR (CI chạy lint, typecheck, test, build).

## Rủi ro
| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Khóa `hidden` cũ do vi phạm đang cho học viên vào học | Cao | Task 6 rà thủ công; Task 3+4 cung cấp công cụ thu hồi |
| Script tích hợp chưa từng chạy, có thể lộ lỗi | Trung | Task 5 để dư thời gian sửa |
| Tiến độ/chứng chỉ có thêm chỗ lọc `status: 'published'` chưa thấy | Trung | Grep `status: 'published'` ở Task 1 và đọc `certificates` |
| Snapshot kiến trúc đổi khi thêm trường | Thấp | Chạy `jest src/architecture -u` rồi xem diff chỉ thêm trường |
| Docker cổng 27117 bị chiếm | Thấp | Đổi cổng ở cả ba lệnh |

## Ngoài phạm vi (cố ý bỏ)
Tutor tự unpublish và xóa khóa (chỉ spec, Task 7); hiện nhãn "không còn khả dụng" trong `/enrolments`; hoàn tiền hay chứng chỉ khi thu hồi.

## Câu hỏi mở
- Chấp nhận việc gọi lại Hide làm tutor nhận thêm một thông báo (Task 3)?
- Khóa đang `pending_review` do tutor sửa: học viên cũ vẫn học bình thường (đã chốt), cần xác nhận Task 1 áp dụng luôn cho tiến độ.
