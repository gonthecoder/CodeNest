# Kế hoạch RAG MVP: Learning Roadmap & Course Recommendations

Ngày thiết kế: 31/10/2026 (Asia/Saigon). Mục tiêu: feature complete ngày 24/11/2026; dành 25–30/11 cho review, sửa lỗi và diễn tập demo. Đây là kế hoạch triển khai, chưa phải feature đã được xây dựng.

Đây là kế hoạch gốc. Luồng hiện hành dùng câu hỏi do tutor tự soạn và Qwen qua Ollama cho Learning Advisor. Xem [quy trình kiểm thử hiện hành](AI-EVALUATION.md).

## 1. Phạm vi đã chốt

- Cá nhân hóa theo mục tiêu học cụ thể, followed tags, quiz performance và tiến độ học hiện có.
- Roadmap gồm các chặng kỹ năng có thứ tự, khóa học nội bộ phù hợp, lý do đề xuất và tiêu chí hoàn thành.
- Chỉ dùng nội dung thật từ khóa học CodeNest đã published. Không lấy Internet làm nguồn RAG, không tạo transcript hoặc khóa học giả.
- Qwen chạy local qua Ollama trên Windows; không dùng Gemini hoặc dịch vụ LLM trả phí cho luồng mới. Các tính năng Gemini hiện có giữ nguyên.
- React → NestJS local → Ollama local; MongoDB Atlas lưu dữ liệu và phục vụ Vector Search nếu cluster hiện tại đáp ứng.
- Có assessment mới hoặc hoàn thành khóa học thì hiện gợi ý xem xét roadmap. Sinh viên yêu cầu tạo đề xuất, xem thay đổi rồi xác nhận; không tự thay roadmap đang dùng.
- Bản đầu không lập lịch theo tuần nên chưa cần thu giờ học/tuần.

Mặc định MVP: khóa miễn phí và trả phí đều có thể được gợi ý, có nhãn giá/quyền truy cập; không tự đăng ký hoặc mua khóa. Có thể gợi ý nền tảng ngoài followed tags khi nguồn khóa học xác nhận sự liên quan và giải thích rõ. Khi chưa có assessment, cho roadmap tạm theo mục tiêu/tag với nhãn chưa đủ bằng chứng.

## 2. Nền tảng hiện có và giới hạn

| Phần hiện có                       | Tái sử dụng                                                 | Giới hạn cần giữ đúng                                      |
| ---------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| AssessmentService, QuizAttempt     | Điểm tổng và tagScores do server chấm                       | LLM không chấm lại hoặc đổi điểm                           |
| AssessmentAnalyticsService         | Average/latest/best/count/trend theo tag                    | Average toàn bộ lịch sử; chưa phải mastery được hiệu chuẩn |
| User.followedTags, skillLevel      | Sở thích và trình độ tự khai báo                            | Không coi tag yêu thích là năng lực đã kiểm chứng          |
| Recommendation logic               | Các hàm gap, tag match, level fit, engagement               | Contract cũ có trọng số 45/30/15/10; không đổi ngầm        |
| Enrolment, LearningProgressService | Khóa đã học/đang học và completion thực tế                  | Roadmap phải xét cả khóa đã đăng ký nhưng chưa hoàn thành  |
| My Learning                        | Vị trí hiển thị roadmap, evidence và course recommendations | Các section giữ loading/error độc lập                      |
| clearLearningData                  | Reset assessment/subjects/progress/all                      | Phải mở rộng xóa dữ liệu cá nhân phát sinh từ RAG          |

Điểm/tag hiện là trung bình phần trăm của các attempt, chưa cân số câu, độ khó hay retake. Attempt cũ không snapshot đầy đủ nội dung/đáp án phiên bản tại lúc thi; không tái dựng độ chính xác lịch sử từ câu hỏi hiện hành. Ngưỡng strength 70 hiện có không tự động trở thành điều kiện tốt nghiệp roadmap. Hoàn thành khóa học cũng không đồng nghĩa đã thành thạo kỹ năng.

Máy kiểm tra hiện có khoảng 15,7 GiB RAM và RTX 3050 Laptop khoảng 4 GiB VRAM. Chưa tìm thấy lệnh Ollama trong PATH; chưa xác nhận đã cài hay chưa. Cluster Atlas, dữ liệu khóa học thật và tốc độ model chưa được kiểm tra trực tiếp.

## 3. Kiến trúc MVP

Luồng tạo đề xuất:

1. Nest đọc goal, followed tags, analytics và tiến độ của chính user đang đăng nhập.
2. Tạo truy vấn theo mục tiêu và các tag có evidence cần cải thiện; không biến tag chưa được test thành điểm 0.
3. Embedding local → Atlas Vector Search → danh sách khóa ứng viên.
4. Server kiểm tra lại khóa còn published, nguồn còn đúng phiên bản; xếp hạng bằng mức liên quan mục tiêu và các hàm scoring hiện có.
5. Qwen nhận evidence có cấu trúc và nguồn khóa đã kiểm tra; trả JSON gồm chặng học, course IDs, giải thích và source IDs.
6. Server validate JSON, IDs, nguồn và completion criteria; lưu một proposal, chưa áp dụng.
7. Sinh viên xem và xác nhận; server kiểm tra phiên bản/dữ liệu lần nữa rồi cập nhật active plan.

Phân công trách nhiệm:

- **Server:** điểm, evidence, quyền truy cập, khóa hợp lệ, completion và điều kiện chuyển phiên bản.
- **RAG retrieval:** tìm khóa học thật phù hợp với mục tiêu và evidence.
- **Qwen:** đề xuất cách nhóm/sắp xếp chặng và diễn giải từ nguồn cho phép.
- **Sinh viên:** quyết định áp dụng hoặc giữ roadmap hiện tại.

Một LearningRoadmapModule mới là đủ. Dùng contract DI nhỏ cho text generation và embedding, một Ollama adapter triển khai cả hai qua native fetch. Model, địa chỉ và timeout là cấu hình; nghiệp vụ không import hoặc hardcode model Qwen. Không xây sẵn adapter cho provider chưa dùng.

Ứng viên benchmark đầu tiên là [qwen3:4b](https://ollama.com/library/qwen3:4b) cho generation và [qwen3-embedding:0.6b](https://ollama.com/library/qwen3-embedding:0.6b) cho embedding. Đây là lựa chọn thử nghiệm theo phần cứng, chưa phải cam kết tốc độ. Model generation và embedding có vai trò riêng; cùng một model embedding và cấu hình phải được dùng lúc index và query. [Ollama embeddings](https://docs.ollama.com/capabilities/embeddings).

Ollama hỗ trợ JSON Schema cho structured outputs; vẫn phải validate ở Nest bằng Zod đã cài. Repo đang dùng Zod 3, nên không sao chép ví dụ z.toJSONSchema của Zod 4 mà không kiểm tra tương thích. [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs).

## 4. Nguồn RAG và dữ liệu tối thiểu

### Course knowledge

Bắt đầu bằng **một knowledge document có giới hạn độ dài cho mỗi khóa đã kiểm tra**, dùng title, summary, mô tả công khai, tags, difficulty và tiêu đề module/bài học thật. Chưa cần chia transcript thành nhiều chunk vì đầu ra hiện ở cấp khóa học.

- Chỉ chọn các course IDs đã audit nội dung cho tập demo; script index nhận danh sách rõ ràng và luôn kiểm tra published. Published một mình chưa đủ vì seed có placeholder.
- Không nhúng transcript, nội dung bài học có trả phí, đường dẫn R2, video URLs, đáp án quiz hoặc dữ liệu user vào index dùng chung.
- Loại nội dung rỗng/placeholder bằng kiểm tra nguồn và duyệt thủ công; không chỉ dựa vào một regex đoán nội dung giả.
- Document gồm courseId, source fields/text, tagIds, difficulty, source version/content hash, embedding model/dimension, embedding và indexedAt. Có unique index theo courseId.
- Script chạy lại an toàn, chỉ embed khi nội dung/model thay đổi và thay một document atomically; dọn bản của khóa không còn hợp lệ.
- Khi khóa thay đổi hoặc bị ẩn/xóa, đối chiếu DB gốc trước lúc đưa vào prompt và lưu/accept. Nguồn lệch phiên bản bị bỏ qua cho tới khi index lại, dù search index chưa kịp đồng bộ.
- Reindex thủ công bằng script cho development/demo; ghi rõ thao tác sau khi sửa/publish nội dung. Chưa cần worker hoặc scheduler.
- Đổi embedding model/dimension phải rebuild embeddings/index; không trộn vector không tương thích.

Dùng Atlas Vector Search với embeddings tự tạo local, không dùng automated embedding từ dịch vụ khác. Kiểm tra index quota/quyền truy cập trong Phase 0; tài liệu hiện hành cho phép tổng cộng ba Search/Vector indexes trên Free cluster, nhưng chưa xác minh cluster của dự án. [Atlas limits](https://www.mongodb.com/docs/search/deployment/feature-compatibility/).

Tag không phải bộ lọc cứng duy nhất: mục tiêu có thể cần kiến thức nền ngoài tags đã chọn. Bộ lọc bắt buộc là nguồn đủ điều kiện; semantic retrieval lấy ứng viên rộng rồi rerank theo goal, tag gaps, difficulty và tiến độ. Chốt giới hạn top-k/context sau benchmark, không tự coi similarity score là phần trăm năng lực hoặc xác suất thành công.

Catalog chưa có prerequisite graph. MVP chỉ khẳng định prerequisite/outcome khi mô tả thật xác nhận; nếu thiếu, dùng thứ tự gợi ý bảo thủ theo độ khó và ghi rõ giới hạn. Không tuyên bố roadmap bao phủ đầy đủ một nghề khi catalog thiếu khóa phù hợp. Nếu cần thứ tự tiên quyết chắc chắn cho demo, tutor phải bổ sung metadata thật vào dữ liệu khóa học trước nghiệm thu, thay vì để model bịa quan hệ.

### Learner context và roadmap

- Evidence theo tag: average/latest/best/count/trend; kèm goal, followed tags, declared level và course progress. Không gửi email, tên, password, JWT hoặc user ID vào prompt.
- Không embed hồ sơ hoặc lịch sử cá nhân vào collection course knowledge.
- Một LearningRoadmap document/user: goal mong muốn, revision, active plan/version và tối đa một pending proposal. Active plan và proposal có input snapshot/fingerprint riêng cho goal, tags, evidence và nguồn catalog; proposal có baseActiveVersion. Generate/discard không ghi đè baseline hoặc xóa cờ stale của active plan. Accept mới chuyển baseline của proposal thành baseline active.
- Mỗi stage có ID ổn định do server quản lý, mục tiêu/tag liên quan, course IDs thật, lý do, source references và completion criteria có cấu trúc.
- Completion MVP là hoàn thành course theo logic tiến độ hiện có. Assessment gợi ý để đánh giá lại; không ép ngưỡng điểm mới hoặc bịa quiz chưa tồn tại.
- Course recommendation là đầu ra chung với proposal: khóa được chọn, lý do, evidence, nguồn và trạng thái đăng ký/giá do server lấy. Không cần hai lần gọi LLM cho recommendations và roadmap.

## 5. Các phase triển khai

Ước lượng 15–18 ngày công tập trung cho một người đã quen codebase, với dữ liệu demo được chuẩn bị song song. Các ngày dưới đây là mốc mục tiêu, không phải cam kết trước benchmark và audit dữ liệu.

| Phase                                   | Mốc mục tiêu | Công việc chính                                                                                                                  | Điều kiện hoàn thành                                                                                                                             |
| --------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0 — Khả thi và contract                 | 01–02/11     | Cài/kiểm tra Ollama, benchmark Qwen + embedding, xác minh Atlas Vector Search, chốt schema output và ngân sách thời gian/context | Gọi local thành công, sinh JSON validate được; tạo/query vector index với local embeddings; ghi cold/warm latency và RAM/VRAM                    |
| 1 — Evidence và dữ liệu thật            | 03–05/11     | Chuẩn hóa learner context; lưu goal; audit/chuẩn bị tập khóa published; xác định coverage và thiếu prerequisites                 | Có tối thiểu một hành trình demo bằng nội dung thật; ca thiếu dữ liệu/khóa phù hợp có expected behavior; không cần LLM vẫn đọc được context đúng |
| 2 — Provider và retrieval               | 06–09/11     | DI contracts/Ollama adapter, script index/reindex, Atlas query, kiểm tra nguồn/version, deterministic rerank/fallback            | Query goal/tag trả nguồn đúng; loại placeholder/unpublished/stale; reindex không tạo trùng; ngắt provider/index có fallback rõ ràng              |
| 3 — RAG backend                         | 10–14/11     | Generate recommendations + staged roadmap, validate grounding/criteria, lưu proposal/active plan, accept/discard theo revision   | API tạo → xem → accept chạy end-to-end; proposal không tự active; ID bịa/JSON lỗi bị chặn; không mất plan cũ khi model lỗi                       |
| 4 — My Learning và cập nhật có xác nhận | 15–19/11     | Form goal, roadmap stages, course cards/sources, so sánh đề xuất, update-available, cache/reset/privacy                          | Sau quiz/course completion có gợi ý; chỉ accept mới thay plan; giữ tiến độ hợp lệ; reset không để sót evidence trong roadmap/UI                  |
| 5 — Đánh giá và ổn định                 | 20–24/11     | Eval retrieval/roadmap, integration/E2E, accessibility, regression, offline/stale/concurrency checks, runbook/demo script        | Đạt rubric, mọi kiểm tra bắt buộc pass, có bản demo lặp lại được và hướng dẫn khởi động/reindex/fallback                                         |
| Buffer — Review và bug fixing           | 25–30/11     | Review, sửa blocker, diễn tập khi provider/Internet lỗi, đóng băng phạm vi                                                       | Demo sẵn sàng trước 01/12/2026; không thêm feature lớn                                                                                           |

Phase 0 là gate thật: không tăng model hoặc xây UI sâu khi chưa chứng minh máy chạy được. Atlas không dùng được thì xác định nguyên nhân/quota trước; deterministic fallback vẫn cho phép phát triển UI nhưng không được coi là hoàn tất phần RAG. Nếu Atlas thực sự không phù hợp, chốt phương án similarity trong Nest cho catalog nhỏ dựa trên benchmark, không mặc định thêm vector database mới.

Phase 1 là gate chất lượng: nếu chưa có đủ nội dung thật để nối chặng, giảm số mục tiêu demo và trả partial roadmap, không lấp chỗ trống bằng khóa hoặc transcript giả.

## 6. API và luồng cập nhật dự kiến

| API mới, JWT-scoped theo CurrentUser                   | Mục đích                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| GET /me/learning-roadmap                               | Đọc goal, active plan, pending proposal, recommendations và cờ dữ liệu mới; không gọi LLM      |
| POST /me/learning-roadmap/proposals                    | Nhận goal/expected revision, lấy evidence tại server, tạo proposal cùng course recommendations |
| POST /me/learning-roadmap/proposals/:proposalId/accept | Xác nhận đúng proposal/revision; kiểm tra lại sources/evidence rồi cập nhật active plan        |
| DELETE /me/learning-roadmap/proposals/:proposalId      | Bỏ đề xuất; active plan giữ nguyên                                                             |

Đường dẫn là contract dự kiến để triển khai; controller/DTO phải theo convention hiện có, giới hạn độ dài goal, khóa unknown fields và chặn client truyền context/score của người khác.

1. Sau quiz submit hoặc thay đổi course completion, frontend invalidate query roadmap.
2. GET đối chiếu fingerprint của goal/tags, assessment evidence, completion chuẩn hóa và nguồn catalog với bản đang dùng. Không dùng watchedSeconds/lastAccessAt thay đổi liên tục làm trigger.
3. UI hiển thị có dữ liệu mới và nút xem đề xuất điều chỉnh. Chỉ khi user yêu cầu mới gọi POST generation.
4. UI hiển thị chặng giữ lại/thay đổi và lý do; accept hoặc giữ bản hiện tại.
5. Accept dùng atomic compare-and-set theo owner/revision/base active version. Kiểm tra lại fingerprint, quyền và sources trước khi ghi; nếu phát hiện dữ liệu khác proposal thì trả conflict để review lại. Lưu evidenceAsOf cho lần kiểm tra này. CAS bảo vệ các thao tác roadmap cạnh tranh và reset, không tạo transaction snapshot cho mọi collection nguồn: dữ liệu phát sinh sau freshness check được phát hiện ở GET tiếp theo và hiện gợi ý cập nhật. Không cam kết mọi source mutation đồng thời đều trả conflict.

Không inject RoadmapService vào AssessmentService: AssessmentModule đã phụ thuộc RecommendationsModule; đọc staleness từ roadmap tránh dependency cycle và không làm lưu điểm phải chờ model. Completion có thể đến từ nút đánh dấu hoặc watch-time auto-completion; dùng summarizeLessonProgress cho cả hai, không chỉ kiểm tra CourseProgress.completedAt.

Server giữ phần đã hoàn thành còn hợp lệ và các course/stage IDs ổn định khi chấp nhận đề xuất. Accept không ghi lại LessonProgress/CourseProgress. Nếu user chủ động uncomplete/reset hoặc giáo trình thay đổi thì đánh giá lại completion theo dữ liệu thật, không khóa vĩnh viễn trạng thái cũ.

## 7. Fallback, bảo vệ dữ liệu và regression

- Ollama offline/model thiếu/timeout/JSON không hợp lệ: bỏ output lỗi; trả các khóa có nguồn hợp lệ bằng rules hiện có và trạng thái fallback. Có thể tạo lộ trình tạm bảo thủ khi dữ liệu hỗ trợ; nếu không thì giữ active plan và nêu chưa đủ dữ liệu để tạo đề xuất mới.
- Embedding hoặc Vector Search lỗi: dùng metadata/tag/rule ranking từ tập khóa đã audit, ghi rõ chưa dùng semantic retrieval. Nếu MongoDB chính cũng lỗi, trả lỗi section rõ ràng; không bịa fallback từ dữ liệu không có.
- Không âm thầm gọi Gemini hay dịch vụ trả phí. Request có timeout tổng, context/output cap và giới hạn generation đồng thời theo kết quả Phase 0; không retry vô hạn. Đọc roadmap đã lưu vẫn hoạt động khi Ollama tắt.
- Nguồn text và goal là dữ liệu không đáng tin: giới hạn kích thước, tách khỏi system instructions, không cấp tools cho LLM; whitelist course/source IDs, validate quyền và render text an toàn. Không lưu/hiển thị chain of thought.
- Log tối thiểu: model/version, source IDs, latency, fallback reason; không log prompt đầy đủ hoặc PII.
- Reset bất kỳ scope assessment/subjects/progress/all sẽ xóa toàn bộ personalized roadmap/proposal vì có chứa suy luận từ các nguồn này; cập nhật nội dung xác nhận trong UI. Xóa goal cùng roadmap; không đụng course knowledge dùng chung.
- Generation đang chạy chỉ được lưu bằng update đúng document/revision đã đọc, không upsert muộn. Sau reset, tác vụ cũ không được tạo lại dữ liệu cá nhân.
- Giữ contract /recommendations hiện có, trọng số/top-three và hành vi GET không gọi AI; giữ quiz scoring, Gemini question generation/explanations cũ, payment/enrolment và quyền học. RAG recommendations mới nằm trong roadmap response/panel, là bản ưu tiên khi có plan; không thay kiểu dữ liệu API cũ.
- React không gọi Ollama trực tiếp hoặc tự cấu hình provider URL. Ollama chỉ cần truy cập từ Nest local. Demo này cần Internet để kết nối Atlas, dù inference/embedding local và không crawl Internet. API Render từ xa không truy cập được Ollama trên laptop qua localhost; demo chạy Nest local, không đưa public tunnel vào MVP.

## 8. Phạm vi file/module dự kiến

| Khu vực                                                        | Thay đổi dự kiến                                                                                                            |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| apps/api/src/learning-roadmap/                                 | Module/controller/DTO, context/retrieval/generation/lifecycle logic, provider contracts và Ollama adapter; gộp file khi nhỏ |
| apps/api/src/database/database.module.ts và migrations         | Đăng ký CourseKnowledge/LearningRoadmap, unique indexes; cấu hình Atlas Search index riêng và readiness check               |
| apps/api/src/assessment/                                       | Tái dùng exported analytics; thêm regression tests, không viết lại cách chấm                                                |
| apps/api/src/recommendations/recommendation.logic.ts           | Tái dùng pure helpers; không đổi contract service cũ chỉ để phục vụ RAG                                                     |
| apps/api/src/courses/                                          | Tái dùng progress service/utility và published access; tránh thay payment/media                                             |
| apps/api/src/auth/auth.service.ts                              | Xóa roadmap/proposal trong learning-data reset, cập nhật tests/response copy tương ứng                                      |
| apps/api/src/app.module.ts, config.ts, .env.example            | Wiring và RAG config riêng; provider thiếu không làm sập các feature không liên quan                                        |
| apps/web/src/features/courses/ và assessment/profile mutations | Roadmap section trong My Learning; refresh sau quiz/completion/tag changes; privacy/cache handling                          |
| apps/web/src/types/models.ts, App.tsx khi cần                  | API types và composition theo cấu trúc hiện có; chưa cần route riêng                                                        |
| scripts và docs                                                | Lệnh index/reindex có kiểm tra môi trường/quyền, setup Windows, eval fixtures và demo runbook                               |
| API/web tests và architecture contracts                        | Wiring, DTO, fixtures, privacy, snapshots chỉ cho các thay đổi contract có chủ đích                                         |

Không bắt buộc giữ đúng số lượng file/service ở bảng này; triển khai theo convention repo và không tạo lớp chỉ để bọc một hàm.

## 9. Tiêu chí nghiệm thu và đánh giá

### Kiểm tra bắt buộc

- Zero score được giữ; thiếu assessment/tag chưa test không bị coi là yếu. Evidence ít hoặc retake không được mô tả như mastery chắc chắn.
- Các đề xuất cụ thể chỉ reference khóa tồn tại, đã audit và còn published/đúng nguồn; không bịa khóa, quiz, prerequisite, transcript hoặc duration.
- Thiếu khóa phù hợp trả khoảng trống/partial roadmap rõ ràng; không cố điền đủ số chặng.
- Khóa đã đăng ký nhưng chưa xong được cân nhắc trong roadmap; khóa completed không bị gợi học lại bắt buộc vô cớ.
- Course/source/quiz IDs bịa, JSON sai, prompt injection, nguồn hidden/deleted/stale bị xử lý an toàn.
- Pending không tự active; discard giữ bản cũ; accept giữ completion hợp lệ. Hai tab, double accept, nguồn/evidence đổi giữa generation/accept không ghi đè bản mới.
- Reset trong lúc generation không làm dữ liệu đã xóa xuất hiện lại; user A không đọc hoặc accept roadmap của user B.
- Cả manual completion và 80%-watch auto-completion làm UI phát hiện dữ liệu mới; heartbeat không tạo đề xuất trùng.
- Tắt Ollama vẫn xem được plan đã lưu và hoàn thành bài test/course progress; fallback không gọi Gemini. Nguồn đã ẩn không tiếp tục xuất hiện như course còn học được trong active plan.

### Eval cho FYP

Chuẩn bị 10–15 tình huống có expected behavior do người phát triển/tutor duyệt độc lập: user mới, tag yếu/mạnh, mục tiêu trùng tags, mục tiêu cần nền tảng ngoài tags, thiếu khóa, khóa trả phí, khóa đang học, retake, catalog thay đổi và provider lỗi. Chỉ case thật sự có khóa phù hợp mới tính retrieval relevance.

- So sánh baseline recommendation hiện tại với semantic retrieval + rerank; không tuyên bố RAG tốt hơn nếu chưa đo.
- Mục tiêu ban đầu: tối thiểu 80% case có khóa phù hợp đưa được khóa liên quan vào top 3; kiểm tra thủ công tính hợp lý và nguồn của thứ tự chặng.
- Các ràng buộc cơ học về owner, valid IDs, published source và explicit acceptance phải đạt 100% trong bộ test.
- Đo JSON schema success, groundedness theo rubric, fallback rate, cold/warm latency và RAM/VRAM. Thử mục tiêu warm generation không quá 60 giây cho payload demo; chốt timeout/SLO thật sau Phase 0, không dùng số này như benchmark đã đạt.
- Chạy lint, typecheck, API/web tests, build và E2E/axe phù hợp; kiểm tra keyboard/mobile và section loading/error/retry.
- Tách tests mock provider để chạy ổn định khỏi smoke dùng Ollama/Atlas thật; ghi rõ phần nào đã được chạy. Không dùng production DB làm fixture.

## 10. Điểm dừng MVP và rủi ro

Đầu ra cuối: module backend RAG có fallback, index dữ liệu thật, My Learning roadmap/recommendations, luồng review/accept/update, privacy cleanup, tests/eval và runbook demo. Dự kiến tối đa hai collections nghiệp vụ mới: CourseKnowledge và LearningRoadmap; không cần kho vector hồ sơ riêng.

Chưa làm chatbot tổng quát, tìm tài liệu Internet, lịch theo tuần, lesson-level/transcript RAG, fine-tuning, agent workflow, framework provider nhiều tầng, queue/Redis, notifications tự động hoặc triển khai phục vụ lượng lớn. Chỉ mở rộng sau khi MVP đạt nghiệm thu.

Rủi ro ưu tiên: (1) nội dung thật/coverage chưa đủ; (2) latency và bộ nhớ local; (3) quyền/quota/kết nối Atlas; (4) assessment chưa đủ để kết luận năng lực; (5) nguồn đổi hoặc privacy reset trong lúc tạo proposal. Phase 0–1 giải quyết hai phụ thuộc đầu vào trước khi đầu tư sâu vào UI và prompt.

Kế hoạch này dựa trên code đã đọc và tài liệu chính thức, chưa cài/chạy model, chưa đọc DB thật và chưa chạy acceptance tests. Chưa thay đổi code nghiệp vụ hoặc cấu hình chạy.
