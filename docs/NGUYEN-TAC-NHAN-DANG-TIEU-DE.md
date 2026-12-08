# Nguyên tắc nhận dạng tiêu đề và màu — Tracking, Form mẫu, PMTK (Syncs)

> Viết lại từ chính mã đang chạy (nhánh `dev/1.x`, 12/09/2026). Số liệu đo trên dự án 010 / 8412.
> Chỗ nào mã hiện tại **đi ngược nguyên tắc** thì ghi ở mục 5 — chưa sửa, chờ duyệt.

## 0. Nguyên tắc gốc

Lõi của Ti-MAT là **nhận dạng tiêu đề**, không phải màu:

```
tiêu đề cột Tracking  →  vai trò  vùng.trường  →  dòng form × cột form  →  ô thật trong file xuất
   (đọc từ chữ)            (14 vai, cố định)        (đơn mapping)            (tra lại từ chữ của form)
```

- Nạp file vào là phải hiểu được: Tracking có những tiêu đề nào, mỗi tiêu đề là vai trò gì; form mẫu có những dòng/cột nào cần điền.
- **Màu chỉ là quy ước để người dùng nhận ra bằng mắt.** Logic không được phụ thuộc vào màu.
- **Cập nhật file** (Tracking REV mới, form bản mới, PMTK mới qua Syncs) **không được làm đổi logic**: cái gì nối với cái gì phải giữ nguyên, chỉ toạ độ được tra lại.

Ba tầng, và tầng nào bền:

| Tầng | Lưu bằng | Đổi file thì |
| --- | --- | --- |
| Vai trò `vùng.trường` (`src/tracking.js` `zoneFields`) | tên cố định | không đổi |
| Đơn mapping: vai trò → dòng form · cột form (`src/canvas/rules.js`) | vai trò | **bền** — tra lại ô mỗi lần mở |
| Dòng/cột form → ô thật (`readFormLayout`, `findFormLayout`) | tra từ chữ tiêu đề form | **bền** |
| Cột Tracking → vai trò (`extract.mapping`) | số thứ tự cột | **tra lại theo tiêu đề** mỗi lần nạp REV mới (`src/trackingUpdate.js`, từ 12/09) |

## 1. Tracking

### 1.1 Dòng tiêu đề
Dòng nào trong 30 dòng đầu có **nhiều nhãn ngắn, không phải số, khác nhau nhất** (≥ 3 ô) là dòng tiêu đề (`guessHeaderRow`). Người dùng chỉnh được. 8412: dòng 8.

### 1.2 Dòng băng-rôn (trên tiêu đề)
Trong 4 dòng ngay trên tiêu đề, dòng chỉ có 1–3 ô và có ô dài > 15 ký tự. Ô nào chứa `đệ trình / nhà thầu / contractor / proposal / submit` đánh dấu **nơi bắt đầu vùng đệ trình**.
8412 dòng 7: A `INTERIOR FINISHES SPECIFICATION`, I `Danh mục vật tư nhà thầu đệ trình`.

### 1.3 Bốn vùng và các trường

So khớp: chữ tiêu đề chuẩn hoá (bỏ dấu, chữ thường), **chứa** một trong các chuỗi; chỉ tìm **trong vùng của nó**; mỗi cột một vai; trái sang phải.

| Vùng | Trường (vai trò) | Nhận bằng chữ | Màu quy ước (8412) |
| --- | --- | --- | --- |
| **Chung** | `common.code` ★khoá | code, mã vật liệu, mã hiệu | cam `F79646` |
| | `common.item` | items, item, tên vật liệu, material | cam |
| | `common.location` | location, vị trí, khu vực | cam |
| | `common.no` | no., no, stt, tt | cam |
| **Đề bài** | `contract.details` ★ | details, detail, yêu cầu, spec | đỏ `FF0000` |
| | `contract.manufacturer` ★ | manufacturer, nhà sản xuất, hãng | đỏ |
| | `contract.imageRef` | image reference, image, hình ảnh | đỏ |
| **Đệ trình** | `proposal.details` ★ | details, detail, chi tiết | xanh lá `00B050` |
| | `proposal.manufacturer` ★ | manufacturer, nhà cung cấp, ncc, supplier | xanh lá |
| | `proposal.image` | image, hình ảnh, ảnh | xanh lá |
| **Khác** | `review.leadtime` | leadtime, lead time, thời gian | xanh dương `00B0F0` |
| | `review.coCq` | co&cq, co & cq, cocq, chứng chỉ | xanh dương |
| | `review.remarks` | remarks, ghi chú | xanh dương |
| | `review.evaluation` | note, đánh giá, evaluation, nhận xét | xanh dương |

★ = bắt buộc (thiếu thì báo). Hai cột cùng tên `Manufacturer` phân biệt được **chỉ nhờ vùng** — đây là lý do vùng phải đúng trước khi gán trường.

### 1.4 Ranh giới vùng — hai luật đang có

**Luật chữ** (dùng khi không có màu — CSV, sheet không tô):
- Hết vùng Chung = cột cuối cùng mang tên No./STT/TT/ITEMS/Location/Vị trí/CODE/Mã vật liệu.
- Đầu vùng Đệ trình = ô băng-rôn "đệ trình/nhà thầu…" → nếu không có: cột trống ngăn cách → nếu không có: giữa phần còn lại.
- Đầu vùng Khác = cột đầu tiên sau Đệ trình mang tên Leadtime/CO&CQ/Remarks/Note/Đánh giá, không mang tên trường đệ trình, và phía sau không còn cột đệ trình nào (thêm 12/09).

**Luật màu** (`zonesFromColours`) — phân loại theo sắc độ, không so mã màu chính xác:
- đỏ → Đề bài · cam → Chung · xanh lá → Đệ trình · xanh dương → Khác · xám/trắng → không mang nghĩa.
- Chỉ dùng khi tiêu đề có **cả đỏ lẫn xanh lá**. Khối Chung = dải cam hoặc không tô ở đầu (8412 tô cam cả cột ngăn H — bị bỏ qua).
- Màu đọc được cả ba kiểu Excel ghi: rgb, theme, bảng 56 màu cũ.

**Đo trên 8412:** luật chữ một mình cho ra đúng `{Chung A–D, Đề bài E–H, Đệ trình I–K, Khác L–O}` như luật màu, và 70/70 bản ghi giống hệt (`node tools/measure-csv.mjs`). Tức là với file này, màu không cần thiết cho logic.

### 1.5 Dòng nhóm và dòng vật liệu
- **Dòng nhóm** ("ST — STONE (ĐÁ)"): không có mã, không có số thứ tự, chữ nằm trong các cột Chung và chỉ 1–2 ô. Mọi vật liệu phía dưới thuộc nhóm đó (lên dòng Mô tả chung của form: "STONE").
- **Dòng có số thứ tự là vật liệu** dù không có mã (phụ kiện cuối sheet). Khoá = mã, không có mã thì `row-<số dòng>`.
- Dòng tiếp nối (OPT2, khối liên hệ NCC) nằm ở cột Đề bài/Đệ trình → không phải dòng nhóm.

### 1.6 Nhãn bên trong ô
`Type / Loại : Marble` — nhãn tách theo `/`, **một vế khớp là đủ** (`namedValue`). Dòng Thương hiệu đọc `brand/thương hiệu/name/tên`, không có thì `code/mã`; Loại đọc `type/model/code`; Kích thước lọc dòng có `thickness/size/kích thước/độ dày` hoặc số + mm/cm/m.

## 2. Form mẫu MAT

### 2.1 Dòng tiêu đề form
Dòng đầu tiên (trong 30–40 dòng) chứa các chữ sau; cột nhãn là ô chứa `item / mục`:

| Cột form | Nhận bằng chữ | 8412 |
| --- | --- | --- |
| `contractRef` Mục hợp đồng | contract ref, mục hợp đồng | C6 |
| `contract` Yêu cầu theo HĐ | requirements in contract, yêu cầu theo hợp đồng | D6 |
| `proposal` Đệ trình | contractor proposal, đệ trình của nhà thầu | E6 |
| `evaluation` Đánh giá | evaluation, đánh giá | F6 |

Tiêu đề 8412 tô xanh đậm `0E2841` — **màu này không được dùng**.

### 2.2 Dòng mục — nhận bằng chữ ở cột nhãn (`matchFormRow`)

| Dòng form | Nhận bằng chữ | Đọc từ Tracking | 8412 |
| --- | --- | --- | --- |
| `general` Mô tả chung | mô tả chung, general requirement, general | tên nhóm (C, D, E) | 7 |
| `image` Hình ảnh tham khảo | hình ảnh, image for reference, image | contract.imageRef / proposal.image + ảnh | 8 |
| `brand` Thương hiệu | thương hiệu, brand | nhãn brand/code trong details | 9 |
| `origin` Nơi xuất xứ | nơi xuất xứ, origin, xuất xứ | nhãn origin; "trong nước/nhập khẩu" | 10 |
| `manufacturer` Nhà sản xuất | nhà sản xuất, manufacturer | *.manufacturer | 11 |
| `supplier` Nhà cung cấp | nhà cung cấp, supplier | nhãn supplier; đệ trình rỗng thì manufacturer | 12 |
| `model` Loại/Model | loại/ model, model | nhãn type/model/code; đề bài rỗng thì mã | 13 |
| `size` Kích thước | kích thước, size | dòng kích thước trong details | 14 |
| `technical` Thông số kĩ thuật | thông số kĩ/kỹ thuật, technical data | *.details | 15 |
| `warranty` Bảo hành | bảo hành, warranty | — (Mục HĐ: "Thỏa thuận hợp đồng/ Contract Agreement") | 16 |
| `test` Kiểm tra / thí nghiệm | kiểm tra tại nhà máy, thí nghiệm, inspection, test | review.coCq | 17 |
| `packing` Đóng gói | đóng gói, lưu trữ, packing, storage, handling | — | 18 |
| `leadtime`, `remarks` | tiến độ cung cấp / ghi chú | review.* | *form 8412 không có dòng này — không phải lỗi* |

Cột Đánh giá của mọi dòng (trừ test, packing) chép câu ở `review.evaluation`. Ô không có gì ghi `N/A`.

### 2.3 Ô cam = câu trả lời của chính form
Ô tô cam trong form mẫu là chữ của form, Ti-MAT không ghi đè (bất biến 12). 8412: C8:C15 `N/A`, C16 `Thỏa thuận hợp đồng/ Contract Agreement`, C17:F18 `N/A` — tất cả tô `FFC000`.
Hiện nhận bằng **4 mã màu chính xác** `FFC000 FFBF00 FF9900 ED7D31` — xem 5.④.

### 2.4 Khối so ảnh dưới bảng
Tìm bằng chữ tiêu đề: trái `PHƯƠNG ÁN THEO HỢP ĐỒNG / Follow the contract`, phải `PHƯƠNG ÁN ĐƯỢC DUYỆT / Approved Sample`; ô gộp ngay dưới, cùng cột bắt đầu, là khung ảnh.

## 3. PMTK — Syncs

### 3.1 Nhận dạng tiêu đề
- Sheet tên chứa "tracking", không có thì sheet đầu.
- Dòng tiêu đề: dòng đầu (trong 20 dòng) mà **ghép chữ 4 dòng liền nhau** thì có cả cột Code lẫn cột Thông tin kỹ thuật (tiêu đề PMTK xuống hàng nhiều dòng).

| Trường PMTK | Nhận bằng chữ |
| --- | --- |
| `code` ★ | code, mã vl, mã vật liệu |
| `details` ★ | thông tin kỹ/kĩ thuật, technical |
| `description` | description, mô tả |
| `finish` | hoàn thiện, finish |
| `supplierCode` | supplier's code, mã của ncc, mã ncc |
| `supplier` | supplier's proposal *(cố tình hẹp: "ncc đề xuất" bắt nhầm cột mã)* |
| `note` | note |
| `location` | khu vực, tầng |
| cột duyệt | **theo nội dung**: cột có nhiều chữ APPROVED/REJECT/COMMENT nhất (tên cột đổi theo đợt) |
| cột ảnh | hình ảnh, image — **cột cuối** là ảnh mẫu có chữ ký duyệt |

### 3.2 Nối với Tracking
- **Theo mã vật liệu** (chuẩn hoá), không theo dòng, không theo cột, không theo màu.
- Ghi vào **vai trò**, không vào cột: `details → proposal.details`, `supplier → proposal.manufacturer`, `supplierCode → proposal.brand`, ảnh → `proposal.images`. Không đụng cột Đề bài.
- Lưu ở `project.pmtkSync` theo mã, **tách khỏi cấu hình Tracking** — nạp lại Tracking không mất.
- Hậu tố (`SA-LM01a`) chỉ là phương án khi mã gốc có thật trong Tracking. Mã trùng khác nội dung, hoặc PMTK để trống ô Tracking đang có → dừng lại hỏi.

→ **Syncs đã đúng nguyên tắc**: không dùng màu, không dựa vào vị trí cột của Tracking. Điểm cần biết: nếu REV Tracking mới đổi mã một vật liệu, giá trị đồng bộ của mã cũ không còn gắn vào đâu.

## 4. Tóm lại: màu đang được dùng ở đâu

| Chỗ | Màu làm gì | Có chữ thay thế? |
| --- | --- | --- |
| Chia vùng Tracking | **Quyết định** khi có đủ đỏ + xanh lá | Có — luật chữ, đo khớp 100% trên 8412 |
| Vá cấu hình vùng cũ (`healZones`) | Quyết định chỗ bắt đầu khối Khác | Có thể dùng luật chữ |
| Ô cam của form | **Quyết định** ô nào bị khoá | Chưa — cần nhận theo nội dung |
| Tiêu đề form, dòng mục, PMTK, Syncs | Không dùng | — |

## 5. Chỗ đang trái nguyên tắc — chưa sửa, chờ duyệt

1. ✅ *Đã sửa 12/09 — xem "Đã sửa" cuối tài liệu.* **Nạp lại Tracking xoá sạch cấu hình trích lọc** (`src/main.jsx:451`, `extract = null`): mất vùng, mapping, bàn mapping, **đơn mapping** (`mappingRules`) và **các ô đã sửa tay** (`edits`). Thông báo chỉ nói "mapping dựng lại theo file mới". Dự án 010 hiện có đơn mapping trong `extract` và **kho đơn đang có 0 đơn** — nạp REV09 lúc này là mất đơn.
   *Phòng tạm:* trước khi nạp REV mới, bấm **Lưu thành đơn** trên bàn mapping (kho đơn nằm ngoài dự án, không bị xoá).
2. ✅ *Đã xử lý ở lúc nạp REV — xem "Đã sửa".* **Mapping cột Tracking lưu bằng số thứ tự cột** (`mapping.contract.details = 4`), và **ô sửa tay lưu bằng toạ độ** (`"dòng:cột"`). Đó là lý do (1) phải xoá: REV chèn thêm một cột là mọi số lệch. Đúng nguyên tắc: lưu theo **tiêu đề** (vùng + chữ tiêu đề + thứ tự), sửa tay theo **mã vật liệu + vai trò**; mỗi lần mở tra lại cột.
3. **Màu thắng chữ khi chia vùng**: có màu thì luật chữ không chạy. Sheet tô nhầm màu → chia sai vùng mà không ai được báo. Đúng nguyên tắc: chữ quyết định, màu kiểm chéo; hai bên nói khác nhau thì báo cho người dùng.
4. **Ô cam của form nhận bằng 4 mã màu chính xác**. Form bản khác dùng cam theme hoặc sắc cam khác → Ti-MAT ghi đè câu trả lời của form. Đúng nguyên tắc: nhận bằng **ô mẫu đã có sẵn chữ** (`N/A`, "Thỏa thuận hợp đồng") theo vai của dòng/cột, màu chỉ xác nhận.
5. **Hai bộ đọc form khác nhau**: bàn mapping (`src/canvas/tree.js` `readFormLayout`) và bộ xuất (`src/matExport.js` `findFormLayout` + `findItemRows`) dùng chuỗi nhận khác nhau và luật dừng khác nhau → có thể thấy hai tập ô đích khác nhau. Nên gộp làm một.

### Hướng sửa đề xuất — "hồ sơ tiêu đề"
- Nạp Tracking: đọc ra danh sách tiêu đề `{vùng, chữ chuẩn hoá, thứ tự trong vùng} → vai trò`; mapping lưu theo đó.
- Nạp REV mới: đối chiếu tiêu đề cũ ↔ mới. Khớp hết → giữ nguyên toàn bộ cấu hình, đơn mapping, sửa tay. Khớp một phần → bày bảng "tiêu đề đổi / mất / mới" để người dùng xác nhận trước khi áp — cùng cách Syncs đang làm (xem trước, mâu thuẫn thì hỏi).
- Màu: tô giao diện và kiểm chéo, không quyết định.
- Form: một bộ đọc chung; ô khoá theo nội dung.

## Đã sửa — nạp REV Tracking là đồng bộ (12/09, nhánh `dev/1.x`)

Chọn file Tracking mới cho dự án đã có cấu hình → Ti-MAT đọc bản đang dùng và bản mới, **không upload, không đổi gì** cho tới khi bấm Áp (`src/trackingUpdate.js`, `src/stages/TrackingUpdate.jsx`).

- **Cột**: ghép tiêu đề cũ ↔ mới theo thứ tự (dãy con chung dài nhất) — chịu được chèn, xoá cột. Tiêu đề đổi chữ chỉ là **đoán** (giống ≥ 20% từ), chặn nút Áp tới khi người dùng chọn "cùng một cột / hai cột khác". Cột mới vào **hàng chờ**, theo vùng của cột bên trái (hoặc vùng bên phải nếu tên nó là tên trường của vùng ấy).
- **Dòng**: ghép theo mã vật liệu; không mã thì theo tên + STT; còn lại theo nội dung dòng.
- **Đi theo**: vùng, mapping, trường tự thêm, ô sửa tay, node Tracking của bàn mapping, khoá `row-N` trong ghi chú / đánh giá / spec / mã ẩn. Đơn mapping giữ nguyên (nó vốn nói bằng vai trò).
- **Ô sửa tay thắng file mới** (quyết định 1). Ô nào file mới cũng đổi thì liệt kê, muốn thì chọn lấy giá trị file. Ô không còn chỗ (mã bị bỏ, cột bị xoá) lưu vào `extract.lostEdits`, không mất im.
- **Cả cột đề bài được cập nhật** (quyết định 2) — đây là chính file Tracking gốc.
- Ảnh ít đi (ví dụ đổi sang CSV) thì nói thành một câu cảnh báo, không lẫn vào bảng thay đổi chữ.
- "Nạp như Tracking khác (bỏ cấu hình cũ)" giữ lối cũ khi đúng là một Tracking khác; ít hơn nửa tiêu đề cũ còn lại thì Ti-MAT gợi ý lối này.

Kiểm: `node tools/smoke-tracking-update.mjs` (32/32) trên cấu hình thật của dự án 010 — REV giả chèn cột, đổi tên cột, +2 / −1 mã, sửa 3 ô: bàn mapping cho giá trị y hệt ở mọi vật liệu không đổi; file xuất chỉ khác đúng sheet SA-GL02, thêm SA-XX98/XX99, bớt SA-ST05.

Còn mở: 3, 4, 5 ở trên; và ô sửa tay vẫn *lưu* bằng toạ độ — chỉ được tra lại lúc nạp REV.

## Đã sửa — 1.1.0: chữ trước màu, nội dung kiểm tiêu đề, form ô vàng

- **Chia vùng (mục 3, một phần):** băng-rôn gộp ô phía trên tiêu đề ("ORIGINAL SPECIFICATION", "TTT SUBMIT", "…nhà thầu đệ trình") được đọc **trước** màu. Tracking 8400 tô A–K xanh lam/tím, L–Y xanh lá — theo màu thì không có vùng đề bài; theo chữ thì đúng A–C │ D–G │ H–K │ L–Y. Sheet không có băng-rôn đệ trình vẫn đi màu rồi tới tên cột như cũ (8412 không đổi).
- **Tiêu đề nói sai thì nội dung sửa:** cột mang tiêu đề "Code" mà 100% ô là số là cột STT; cột có ≥ 50% ô là mã vật liệu mới là cột mã. Cấu hình **đã lưu** không bị sửa ngầm — Ti-MAT báo và để người dùng bấm "Nhận lại theo tiêu đề".
- **Cột không tiêu đề vẫn có vai:** cột ngay sau một cột Details toàn nhãn ("Description/ Mô tả :…") là cột giá trị của nó.
- **Form ô vàng:** ô nhận giá trị là ô **tô vàng** trong form master — đây là quy ước người dựng form đặt ra, nên màu ở đây là dữ liệu của form chứ không phải đoán. Nhưng ô được gắn với trường qua **nhãn chữ** bên cạnh, và công thức lưu theo trường: form bản mới dời ô, hay đổi màu vàng sang sắc khác trong dải FFFF00 / FFFF66 / FFFF99, vẫn trúng.
