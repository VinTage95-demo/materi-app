# Ecosystem Map — Ti-Vi Central Brain

## 1. Mục tiêu

Ti-Vi là bộ não trung tâm của hệ sinh thái vật liệu. Người dùng làm việc chủ yếu với Ti-Vi; các module như Ti-MAT, Ti-Note, Agen Translate và những module tương lai là năng lực chuyên môn được Ti-Vi gọi đúng lúc, đúng phạm vi.

Mục tiêu không phải gom mọi thứ thành một app khổng lồ. Mục tiêu là tạo một hệ thống các module bổ trợ lẫn nhau, liên kết dữ liệu có kiểm soát, có nguồn chứng cứ, có lịch sử học hỏi và có khả năng mở rộng mỗi ngày.

## 2. Vai trò từng phần

### Ti-Vi

Ti-Vi là agent AI chuyên tư vấn vật liệu, điều phối workflow, phân tích dữ liệu triển khai và kết tinh tri thức từ toàn hệ sinh thái.

Ti-Vi được phép:

- hiểu ý định người dùng;
- gọi module phù hợp;
- tổng hợp dữ liệu từ nhiều nguồn;
- tư vấn vật liệu, cảnh báo rủi ro, đề xuất hướng xử lý;
- quan sát thói quen và pattern làm việc;
- tạo tri thức đề xuất ở trạng thái candidate;
- giải thích nguồn và mức chắc chắn của câu trả lời.

Ti-Vi không được tự động:

- ghi đè tri thức đã duyệt;
- biến thói quen cá nhân thành tiêu chuẩn chung;
- tự kết luận tương đương kỹ thuật khi chưa đủ chứng cứ;
- sửa hồ sơ triển khai hoặc hồ sơ MAT nếu người dùng chưa xác nhận;
- lấy nguồn web bất kỳ làm chân lý.

### Ti-MAT

Ti-MAT là module hồ sơ vật liệu: Tracking, Spec, Form MAT, mapping, QC, double check và xuất file theo form dự án.

Ti-MAT phải giữ các bất biến hiện có: không ghi đè file nguồn, không tự viết nội dung đệ trình thay nhà thầu, không phá định dạng form, không tự approve sai lệch chưa xác nhận.

Ti-Vi có thể gọi Ti-MAT để:

- kiểm tra một bộ hồ sơ vật liệu;
- đọc khác biệt giữa Tracking, Spec và Form;
- hỏi nguyên nhân vì sao một dòng bị cảnh báo;
- đề xuất việc cần người dùng xác nhận;
- ghi bài học đã được duyệt vào Knowledge Core.

### Ti-Note / Material Intelligence

Ti-Note là module thư viện, ghi chú và tri thức vật liệu: material library, taxonomy, spec fields, vendor hints, decision guides, Tracking/Spec/Note đồng bộ.

Ti-Note là một nguồn tri thức sống cho Ti-Vi. Tri thức từ Ti-Note có thể dùng để tư vấn, nhưng nếu là tri thức mới sinh hoặc suy luận mới thì vẫn phải giữ trạng thái candidate trước khi nâng lên approved.

### Agen Translate

Agen Translate là module đọc, dịch, QA và hiểu tài liệu kỹ thuật đa ngôn ngữ. Nó chịu trách nhiệm với thuật ngữ, protected tokens, translation memory, bilingual review và kiểm soát lỗi dịch thuật.

Ti-Vi có thể gọi Agen Translate để:

- dịch spec, catalogue, email, BOQ, tender;
- giữ nguyên mã, kích thước, tiêu chuẩn và đơn vị;
- tìm thuật ngữ song ngữ phù hợp ngữ cảnh;
- tạo candidate term hoặc translation memory sau khi người dùng duyệt.

### Module tương lai

Các module mới có thể được thêm theo cùng nguyên tắc:

- Ti-Spec: phân tích spec và checklist kỹ thuật;
- Ti-BOQ: bóc tách BOQ, tender, khối lượng;
- Ti-Cost: tư vấn chi phí và lựa chọn thay thế;
- Ti-Procure: nhà cung cấp, lead time, hồ sơ mua hàng;
- Ti-Render: liên kết hình ảnh, material board, phối cảnh;
- Ti-QA: kiểm tra chéo hồ sơ trước phát hành.

Mỗi module là một năng lực chuyên môn. Ti-Vi là lớp hiểu, gọi, phối hợp và giải thích.

## 3. Knowledge Core

Knowledge Core là trí nhớ dài hạn dùng chung. Nó không thuộc riêng một module nào.

Các nhóm dữ liệu chính:

- material concept: khái niệm vật liệu và thuộc tính kỹ thuật;
- technical term: thuật ngữ đa ngôn ngữ, biến thể theo domain;
- project knowledge: quyết định, quy ước và ràng buộc theo dự án;
- supplier/vendor knowledge: nhà cung cấp, năng lực, cảnh báo, lịch sử;
- approved decision: lựa chọn đã được duyệt, kèm bối cảnh;
- translation memory: đoạn dịch đã duyệt;
- protected token rule: mã, số, đơn vị, tiêu chuẩn, revision, model;
- user behavior memory: thói quen, phong cách, lựa chọn lặp lại;
- evidence/source: nguồn chứng cứ, file, URL, người duyệt;
- review queue: tri thức đang chờ kiểm duyệt.

Mỗi record tối thiểu cần có:

```yaml
id:
type:
content:
source_app:
source:
scope:
confidence:
status:
evidence:
created_at:
updated_at:
reviewed_by:
```

Trạng thái chuẩn:

```text
observed -> candidate -> reviewed -> approved
```

Trạng thái phụ:

```text
deprecated
blocked
conflict
```

## 4. Data Ingestion & Learning Policy

Nguyên tắc chính:

**Ti-Vi có thể tự động nạp và tự động phân tích. Ti-Vi chỉ được tự động học vào tầng candidate. Approved knowledge phải có nguồn rõ, luật rõ hoặc người dùng xác nhận.**

### Nguồn dữ liệu nội bộ

- Ti-Note Knowledge: taxonomy, material groups, applications, warnings, spec fields;
- Ti-MAT: Tracking, Spec, Form MAT, kết quả QC, quyết định duyệt, lỗi hồ sơ;
- Agen Translate: bản dịch đã duyệt, thuật ngữ song ngữ, protected token checks;
- Ti-Vi conversations: câu hỏi, quyết định, phản hồi, chỉnh sửa của người dùng.

### Nguồn dữ liệu dự án

- hồ sơ vật liệu;
- catalogue và datasheet nhà cung cấp;
- project spec;
- BOQ, tender, contract/commercial notes;
- bản vẽ, schedule, finish list;
- email, comment, review log nếu sau này được kết nối.

### Nguồn dữ liệu bên ngoài

- website hãng;
- catalogue hoặc datasheet chính thức;
- tiêu chuẩn kỹ thuật;
- tổ chức nghề nghiệp;
- tài liệu học thuật hoặc nguồn chuyên ngành uy tín.

Nguồn ngoài là evidence, không phải chân lý mặc định. Khi nguồn ngoài mâu thuẫn với project-approved knowledge, Ti-Vi phải báo conflict thay vì tự thay thế.

### Pipeline tự động

```text
Source
-> Ingest
-> Parse / OCR / Extract
-> Detect material, term, token, standard, decision
-> Compare with Knowledge Core
-> Attach evidence and confidence
-> Create candidate knowledge
-> Ti-Vi explains and suggests
-> User/system rule reviews
-> Approved knowledge
```

### Mức tự động

```text
Level 0: chỉ đọc, không lưu
Level 1: lưu observed/candidate
Level 2: dùng để gợi ý, có cảnh báo nguồn và confidence
Level 3: approved sau xác nhận hoặc luật tin cậy rất chặt
```

Ví dụ:

- Người dùng sửa một thuật ngữ giống nhau nhiều lần: Ti-Vi tạo candidate glossary.
- Một datasheet hãng ghi thông số mới: Ti-Vi lưu evidence, chưa biến thành chuẩn chung.
- Một quyết định MAT đã duyệt nhiều lần trong cùng dự án: Ti-Vi tăng confidence trong scope dự án.
- Một thói quen chọn vật liệu lặp lại: Ti-Vi lưu user behavior, không tự biến thành approved technical knowledge.

## 5. Phân biệt tri thức và hành vi

User Behavior Memory không giống Approved Technical Knowledge.

User Behavior Memory giúp Ti-Vi cá nhân hóa tư vấn:

- người dùng thích kiểu câu trả lời nào;
- hay chọn vật liệu nào cho loại dự án nào;
- thường kiểm tra gì trước khi xuất hồ sơ;
- hay sửa thuật ngữ nào;
- nhà cung cấp nào thường được ưu tiên hoặc tránh.

Approved Technical Knowledge là tri thức có thể dùng làm cơ sở kỹ thuật. Nó cần nguồn, bối cảnh, phạm vi và trạng thái duyệt rõ ràng.

## 6. Graph dữ liệu

Hệ sinh thái nên dần ánh xạ dữ liệu thành graph:

```text
Material
-> belongs_to material_group
-> used_in project
-> has_spec source
-> has_supplier vendor
-> has_submission Ti-MAT dossier
-> has_translation translation_memory
-> has_warning risk
-> has_decision approved_decision
-> has_behavior_pattern user_behavior
```

Graph này giúp Ti-Vi trả lời sâu:

- vật liệu này từng dùng ở đâu;
- từng bị lỗi gì;
- nhà cung cấp nào ổn;
- thuật ngữ nào đã duyệt;
- spec nào là nguồn;
- quyết định nào chỉ đúng trong một dự án;
- lựa chọn nào là thói quen cá nhân, không phải tiêu chuẩn.

## 7. 3D Thought Canvas

Ti-Vi không nên chỉ là một khung chat chữ. Người dùng cần một không gian tương tác tri thức trực quan, có thể nhìn thấy dữ liệu thô, mối liên hệ, cụm tri thức, mức chắc chắn, dòng suy luận và đề xuất hành động.

Hướng giao diện lấy cảm hứng từ ba lớp hình ảnh:

- data stream hội tụ: tài liệu, hình ảnh, âm thanh, bảng tính, chat, project log chảy vào một trung tâm xử lý;
- layered knowledge base: raw knowledge stream -> vector retrieval -> memory cards -> knowledge graph -> insight/strategy -> agent;
- decision flow graph: nhiều điểm dữ liệu nhỏ gom thành cụm, nối sang các hướng kết luận hoặc hành động.

Đây là nguyên tắc sản phẩm, không phải trang trí. Mỗi điểm sáng, node, card, cạnh nối hoặc cụm 3D phải đại diện cho một đối tượng có dữ liệu thật phía sau.

### Các tầng hiển thị

```text
Layer 01: Raw Knowledge Stream
  file, chat, spec, tracking, image, web source, project log

Layer 02: Retrieval Space
  chunk, embedding, keyword index, protected token, source hit

Layer 03: Memory Cards
  concept, fact, warning, decision, translation, behavior pattern

Layer 04: Knowledge Graph
  material, project, supplier, source, term, risk, dependency

Layer 05: Insight & Strategy
  classification, routing, comparison, recommendation, action plan

Layer 06: Ti-Vi Agent
  hỏi đáp, điều phối module, gọi tool, cập nhật candidate, trả kết quả
```

### Tương tác chính

Người dùng có thể:

- zoom từ toàn cảnh hệ sinh thái xuống một vật liệu, một dự án, một lỗi hoặc một quyết định;
- bấm một node để xem nguồn, confidence, status, lifecycle và app sinh ra nó;
- kéo một card tri thức vào câu hỏi hoặc workflow để Ti-Vi dùng làm ngữ cảnh;
- lọc theo dự án, nhóm vật liệu, module, trạng thái duyệt, độ tin cậy, thời gian;
- xem đường đi từ raw source -> candidate -> reviewed -> approved;
- so sánh hai nhánh lựa chọn vật liệu hoặc nhà cung cấp;
- yêu cầu Ti-Vi giải thích vì sao một kết luận được đưa ra.

### Quy tắc trực quan

- Màu thể hiện domain hoặc module, không thể hiện đúng/sai nếu chưa có verdict.
- Độ sáng hoặc độ dày cạnh thể hiện confidence/evidence strength.
- Node candidate phải khác rõ với node approved.
- Conflict phải hiện như trạng thái cần xử lý, không bị tự hòa giải.
- User behavior memory phải tách khỏi technical knowledge.
- Mọi kết luận đều phải truy ngược được về nguồn.

### Nguyên tắc triển khai

Giai đoạn đầu không cần dựng toàn bộ 3D engine. Có thể bắt đầu bằng một prototype đọc dữ liệu giả hoặc schema mẫu:

```text
Knowledge object -> graph node/card -> 2D/3D canvas -> click shows source/status/confidence
```

Khi triển khai thật, ưu tiên WebGL/Three.js hoặc graph canvas có hiệu năng tốt. Nhưng phần quan trọng nhất vẫn là data model: giao diện đẹp chỉ có ý nghĩa khi mỗi tương tác dẫn về nguồn, trạng thái và hành động rõ ràng.

## 8. Ranh giới an toàn

Ti-Vi phải luôn phân biệt:

- dữ liệu nguồn và lời khuyên;
- fact và inference;
- project-specific và global;
- user preference và technical requirement;
- candidate và approved;
- web evidence và nguồn đã duyệt;
- hành động gợi ý và hành động đã được người dùng cho phép.

Mọi hành động có thể làm đổi dữ liệu triển khai phải có xác nhận hoặc chính sách rõ.

## 9. Milestone tiếp theo

Milestone nhỏ, an toàn:

1. Giữ tài liệu này làm bản đồ hệ sinh thái đầu tiên.
2. Tạo schema tối thiểu cho Knowledge Core.
3. Tạo danh sách source types và learning states.
4. Tạo protected-token checker độc lập, không đụng runtime Ti-MAT.
5. Tạo prototype Ti-Vi chat chỉ đọc: hỏi, tra, giải thích nguồn, đề xuất candidate.
6. Tạo prototype 3D Thought Canvas chỉ đọc bằng dữ liệu mẫu: raw stream, memory cards, graph, insight/action.

Chưa nên nối Ti-Vi vào quyền ghi dữ liệu của Ti-MAT, Ti-Note hoặc Agen Translate trước khi có review queue và audit log.
