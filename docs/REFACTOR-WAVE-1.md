# Báo cáo refactor đợt 1

Ngày: 2026-11-18. Nhánh `refactor/code-quality`. Đợt 1 theo phần "Thứ tự đề xuất" trong [LONG-CODE-AUDIT.md](LONG-CODE-AUDIT.md): ba chỗ xóa được nhiều nhánh nhất mà rủi ro thấp.

**Trạng thái: đã xong và đã kiểm chứng, chưa commit, đang chờ duyệt.** Đợt 2 (`googleCallback`, `checkout`) chỉ bắt đầu sau khi bạn duyệt báo cáo này.

## Kết quả đo

Đo bằng cùng script TypeScript AST dùng trong bản rà soát.

| Hàm | Trước (dòng / nhánh / sâu) | Sau (dòng / nhánh / sâu) |
|---|---|---|
| `learning-roadmap/services/learning-sources.service.ts` `forContext` | 147 / 18 / **7** | 42 / 8 / 2 |
| (mới) `vectorScores` | | 100 / 9 / 2 |
| `features/courses/CheckoutSuccessPage.tsx` `CheckoutSuccessPage` | 144 / **37** / **8** | 106 / 15 / 1 |
| (mới) `features/courses/checkout-view.ts` `checkoutView` | | 66 / 12 / 3 |
| `features/notifications/NotificationBell.tsx` `routeFor` | 38 / **23** / 2 | 4 / 2 / 1 (chuyển sang `notification-routes.tsx`) |
| `features/notifications/NotificationBell.tsx` `iconFor` | 21 / 12 / 1 | 5 / 1 / 0 (chuyển sang `notification-routes.tsx`) |

`vectorScores` vẫn dài 100 dòng, nhưng khoảng 45 dòng trong đó là khai báo pipeline `$vectorSearch`. Phần logic giờ chỉ là một chuỗi kiểm tra, mỗi bước `return` ngay khi gặp lỗi.

## Từng thay đổi

### 1. `forContext` (backend)

**Trước:** 7 tầng if/else lồng nhau; biến `fallbackReason` bị gán ở 7 chỗ, `scores` ở 1 chỗ, nên phải lần từng tầng mới biết kết quả cuối.

**Sau:**
- **Method `vectorScores(sources, query)` mới:** trả về đúng một trong hai, `{ scores }` hoặc `{ fallbackReason }`. Lần lượt chạy các bước: gọi embed, kiểm tra vector, kiểm tra index đầy đủ, vector search, rồi kiểm tra kết quả. Bước nào lỗi thì `return` ngay, không còn `else`.
- **Hàm `providerFallback(error)` mới:** thay ternary đổi mã lỗi của provider.
- **`forContext()` giờ ngắn:** chọn query, gọi `vectorScores`, kiểm tra lại danh sách khóa học đã duyệt, rồi xếp hạng. Phần cuối giữ nguyên.

**Hành vi giữ nguyên:**
- Đủ 7 lý do fallback như cũ.
- Lỗi DB khi đọc `knowledge` vẫn ném ra ngoài (đúng comment có sẵn trong code).
- Lỗi của vector search vẫn thành `VECTOR_SEARCH_UNAVAILABLE`.

**Khác biệt nhỏ, có chủ đích:**
- **Bỏ kiểm tra `if (embedding)`.** Kiểm tra này chỉ tồn tại vì biến có thể chưa được gán sau `catch`. Type `RagProvider.embed()` luôn trả về `Embeddings`, và mọi spec đều mock như vậy.
- **Phạm vi `try` quanh vector search hẹp hơn:** giờ chỉ bao lệnh `aggregate`, không bao phần lọc kết quả. Phần lọc chỉ là phép so sánh thuần nên không thể ném lỗi.

### 2. `CheckoutSuccessPage` → `checkoutView()` (frontend)

**Trước:** trạng thái trang thanh toán được suy ra từ các cờ `paid`, `pending`, `cancelled`, `cancelUnconfirmed`, `checkoutUrl` và một chuỗi `if/else` gán `message`. Trong JSX còn một ternary 3 nhánh để chọn link khóa học.

**Sau:** hàm thuần [checkout-view.ts](../apps/web/src/features/courses/checkout-view.ts) nhận trạng thái payment và trạng thái hủy, rồi trả về mọi thứ trang cần hiển thị: `title`, `message`, `checkoutUrl`, `courseLink { to, label, primary }`, `canCheckAgain` và `canCancel`.
- Chuỗi `message` giờ là các `return` sớm, giữ đúng thứ tự ưu tiên cũ.
- Component chỉ còn gọi `checkoutView()` rồi hiển thị kết quả. Ba nhánh `<Link>` gộp thành một.
- Các biểu thức điều kiện được chuyển nguyên văn từ component cũ.

### 3. `routeFor` / `iconFor` → bảng tra cứu (frontend)

**Trước:** hai chuỗi `if` dài (23 và 12 nhánh) nằm trong `NotificationBell.tsx`.

**Sau:** [notification-routes.tsx](../apps/web/src/features/notifications/notification-routes.tsx) có hai bảng `Record<NotificationType, …>`, mỗi loại thông báo một dòng. Ba helper nhỏ `toEntity`, `always` và `course`/`studio`/`question` thay các nhánh "có `entityId` thì link tới entity, không thì về trang mặc định".
- **Thêm loại thông báo mới:** TypeScript sẽ báo lỗi nếu bảng thiếu loại đó.
- **Loại thông báo client chưa biết** (server gửi loại mới): vẫn trả về `null` và icon `Sparkles`, như cũ.

## Test

| | Trước | Sau |
|---|---:|---:|
| Test API (Jest) | 945 | 945 |
| Test web (Vitest) | 270* | 317 |

\* 270 là số test lúc Phase 4.

**Test mới:**
- **[notification-routes.spec.tsx](../apps/web/src/features/notifications/notification-routes.spec.tsx), 37 test:** đường dẫn có và không có `entityId` cho cả 17 loại, entity không còn tồn tại, loại chưa biết, và icon của từng loại. Bộ test này được viết và **chạy pass trên code cũ trước**: mình chuyển nguyên văn `routeFor`/`iconFor` sang file mới, chạy test, rồi mới đổi sang bảng tra cứu và chạy lại cùng bộ test.
- **[checkout-view.spec.ts](../apps/web/src/features/courses/checkout-view.spec.ts), 10 test:** thiếu mã checkout, đã thanh toán, đã thanh toán nhưng chưa enrol, đã hủy, đang chờ và còn link, SePay trả về `success`, đang chờ mà chưa có link, đang hủy, hủy chưa được xác nhận, và đang tải.

**`forContext`:** không cần viết test mới. `learning-sources.spec.ts` đã phủ đủ 7 lý do fallback, và pass mà không phải sửa.

**Không có test cũ nào bị sửa.**

## Kiểm chứng

| Hạng mục | Kết quả |
|---|---|
| `pnpm -r typecheck` | pass |
| `pnpm -r lint` | 0 lỗi; 1 cảnh báo cũ (`AuthPages` 695 dòng) |
| Jest API | 75 suite, 945 test pass |
| Vitest web | 33 file, 317 test pass |
| `pnpm -r build` | pass (Nest và Vite) |
| `rag:phase2` (Ollama local, Atlas chỉ đọc) | pass |
| `rag:phase5` (Ollama local, Atlas chỉ đọc) | lần 1: 14/15, lần 2: 15/15 |

Case lỗi ở lần chạy `rag:phase5` đầu tiên vẫn là `javascript-zero`: câu trả lời của model không qua được bộ kiểm tra (`INVALID_AI_RESPONSE`). Phần tìm kiếm vẫn chạy đúng (`vectorFallbacks` = 0). Đây là case hay dao động đã thấy ở lần chạy trước, không liên quan tới `forContext`.

**Chưa kiểm chứng:**
- **E2E (Playwright):** chưa chạy, vì `.env` của API trỏ vào Atlas thật.
- **Trang thanh toán thật:** chưa mở để xem bằng mắt; mới kiểm tra qua test và build.

## File thay đổi

| File | Thay đổi |
|---|---|
| `apps/api/src/learning-roadmap/services/learning-sources.service.ts` | `forContext` viết lại; thêm `vectorScores`, `providerFallback` |
| `apps/web/src/features/courses/CheckoutSuccessPage.tsx` | Dùng `checkoutView()` |
| `apps/web/src/features/courses/checkout-view.ts` (mới) | Hàm thuần `checkoutView` |
| `apps/web/src/features/courses/checkout-view.spec.ts` (mới) | 10 test |
| `apps/web/src/features/notifications/NotificationBell.tsx` | Import `routeFor`/`iconFor` thay vì tự định nghĩa |
| `apps/web/src/features/notifications/notification-routes.tsx` (mới) | Bảng tra cứu đường dẫn và icon |
| `apps/web/src/features/notifications/notification-routes.spec.tsx` (mới) | 37 test |

## Trạng thái nhánh

Chưa commit gì trong đợt này. Trong cây làm việc hiện còn ba nhóm thay đổi:
1. Việc sắp xếp lại folder `learning-roadmap/` (đang staged, từ lần trước).
2. `docs/LONG-CODE-AUDIT.md` (chưa có trong git).
3. Đợt 1 và báo cáo này.

Đề xuất commit theo đúng ba nhóm đó, mỗi nhóm một commit, khi bạn duyệt.

## Đợt 2 (chờ duyệt)

`auth/services/google-auth.service.ts` `googleCallback` và `courses/services/course-payment.service.ts` `checkout`, theo hướng sửa trong [LONG-CODE-AUDIT.md](LONG-CODE-AUDIT.md#hướng-sửa-theo-từng-folder).
