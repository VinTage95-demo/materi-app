# Ti-MAT 1.x — Logic hiện tại (chốt để duyệt trước khi phát hành)

> Viết từ chính mã trên nhánh `dev/1.x`, ngày 12/09/2026. Chưa commit, chưa build bản cài.
> Chi tiết luật nhận tiêu đề/màu: `docs/NGUYEN-TAC-NHAN-DANG-TIEU-DE.md`. Bất biến đủ 16 dòng: `AGENTS.md` §3.

## 0. Một trang

Ti-MAT biến **Tracking + Spec gốc + Form mẫu** thành bộ hồ sơ đệ trình vật liệu, **mỗi mã một sheet**. Lõi là
**mapping bằng tiêu đề**, không bằng màu, không bằng toạ độ:

```
Tracking   → bảng chữ rows[r][c] → dòng tiêu đề → 4 vùng → trường (vai trò) → bản ghi theo mã ─┐
Spec gốc   → tìm mã → cắt hàng của mã trong spec gốc ─────────────── ảnh khung "theo HĐ" ──────┤
Form mẫu   → dòng tiêu đề form → dòng mục × 4 cột → ô đích ──────────────────────────────────┤
PMTK       → Syncs theo mã → phần đệ trình mới nhất ─────────────────────────────────────────┤
           đơn mapping (vai trò → dòng form · cột form) + bàn mapping ─────────────────────────┴→ xuất
```

**Mới trong 1.x so với 0.9.7**
1. Tracking đọc thêm **CSV / TSV**.
2. Nạp **bản Tracking mới** cho dự án đã có cấu hình là **đồng bộ, không xoá** (trước: mất sạch mapping, đơn mapping, ô sửa tay).
3. Sheet không tô màu (và CSV) nhận được **khối Khác** theo tên cột → cột Đánh giá của hồ sơ không còn ra toàn N/A.

## 1. Luồng làm việc

`Dashboard` → `Input` (tạo dự án, nạp 3 nguồn bắt buộc: Tracking, Spec gốc, Form) → `Trích lọc` (tab Tracking · Mapping · Spec gốc · Form · Double check) → **Xuất Form MAT**.

## 2. Đầu vào — định dạng

| Nguồn | Đọc được | Ghi chú |
| --- | --- | --- |
| Tracking | `.xlsx .xlsm .xltx .xltm` | đủ: chữ, màu, ô gộp, ảnh (nổi + trong ô), độ rộng cột |
| | `.xls .xlsb` | chỉ chữ — **nói rõ** không có ảnh |
| | **`.csv .tsv`** (mới) | chỉ chữ. Bảng mã: BOM → UTF-8 → *đoán* Windows-1258. Dấu phân cách: `.tsv` / dòng `sep=` / *đoán*. Cái gì đoán thì màn hình ghi "(Ti-MAT đoán)". File rỗng, xlsx/pdf đổi đuôi, nhị phân, ngoặc không đóng → báo nguyên nhân, không trả rỗng |
| | `.pdf` | chưa đọc — màn hình nói "chưa được xây" |
| Form mẫu | họ `.xlsx` | bộ xuất nhân bản chính file này, nên chỉ nhận OOXML |
| Spec gốc | PDF, Excel, Word, ảnh | PDF: cắt hàng theo đường kẻ thật; Excel: dựng lại dòng thành ảnh; Word: chỉ biết có mã nào, **báo ra**, không bịa ảnh; ảnh rời: không dùng để quét |
| PMTK (Syncs) | `.xlsm .xlsx .xls .xlsb` | ảnh hoãn giải nén (file 81 MB) |

Mọi định dạng đổ về **cùng một hình sheet** (`readWorkbook`: `rows, merges, images, widths, rowHeights, fills…`), nên phần sau chạy nguyên xi.

## 3. Nhận dạng Tracking

1. **Dòng tiêu đề**: dòng trong 30 dòng đầu có nhiều nhãn ngắn, không phải số, khác nhau nhất. Người dùng chỉnh được.
2. **Băng-rôn** (≤ 4 dòng trên tiêu đề, 1–3 ô, có ô dài): ô chứa "đệ trình / nhà thầu / contractor…" đánh dấu đầu vùng Đệ trình.
3. **Bốn vùng** — Chung · Đề bài · Đệ trình · Khác.
   - Có màu tiêu đề (đủ đỏ + xanh lá): chia theo sắc độ (cam=Chung, đỏ=Đề bài, xanh lá=Đệ trình, xanh dương=Khác).
   - Không màu: theo chữ — hết Chung ở cột No./ITEMS/Location/CODE cuối cùng; đầu Đệ trình theo băng-rôn → cột trống ngăn cách → giữa; **đầu Khác ở cột Leadtime/CO&CQ/Remarks/Note/Đánh giá đầu tiên** (mới).
   - Đo trên 8412: luật chữ một mình cho đúng vùng như luật màu.
4. **Trường (vai trò)** — 14 vai, tìm **trong phạm vi vùng** theo chữ tiêu đề (bỏ dấu, chứa chuỗi), mỗi cột một vai. Hai cột cùng tên `Manufacturer` phân biệt nhờ vùng.
   `common: code★ item location no` · `contract: details★ manufacturer★ imageRef` · `proposal: details★ manufacturer★ image` · `review: leadtime coCq remarks evaluation`.
5. **Bản ghi**: mỗi dòng có mã hoặc tên là một vật liệu; khoá = mã, không mã thì `row-<số dòng>`. Dòng nhóm ("ST — STONE (ĐÁ)") đặt nhóm cho các vật liệu phía dưới; dòng có số thứ tự luôn là vật liệu.
6. **Sửa ô** lưu ở `extract.edits`, áp lên bản đọc trước khi dựng bản ghi — **file nguồn không bao giờ bị ghi**.
7. **Phân nhóm do người dùng chốt (1.3.14)**. Mọi thứ trên đây là *phỏng đoán*; bảng “Phân nhóm cột” ở tab Tracking cho gán thẳng **cột → (vùng · trường)**, không phụ thuộc ranh giới vùng, và ô đã gán thì được **ghim** (`extract.mappingPinned`, dạng `"vung.truong"`). Ghim rồi thì kéo ranh giới, đổi sheet, nạp Tracking mới đều không đè lên — phần chưa ghim vẫn để máy đoán như cũ. `reviewGrouping()` soát trước khi mapping và nói ra kèm số đếm: cột mã trỏ sai (so tỉ lệ ô là mã vật liệu giữa các cột), khối bắt buộc chưa có cột nào, hai khối dùng chung một cột, dòng dưới tiêu đề trông như dòng thống kê. Điểm nặng hiện thành dải cảnh báo ở mọi tab của Trích lọc. Đo trên Tracking RNSVN 23/09: trước 171 bản ghi · 0 mã đúng dạng · 0 nội dung đệ trình → sau khi chốt 9 cột: 152 · 152 · 141.

## 4. Mapping — ba tầng

| Tầng | Nói gì | Lưu bằng |
| --- | --- | --- |
| Mapping vùng (`extract.mapping`) | cột Tracking nào là vai trò nào | số cột — **tra lại theo tiêu đề mỗi lần nạp REV** |
| **Đơn mapping** (`extract.mappingRules`, `src/canvas/rules.js`) | vai trò nào chạy vào dòng form nào, cột nào, trích ra sao | vai trò; chỉ lưu **phần khác mặc định** (thêm / cắt / sửa quy tắc). Lưu thành đơn dùng lại cho dự án khác (kho `data/timat-mapping-presets.json`, ngoài dự án) |
| Bàn mapping (`extract.canvas`) | hình vẽ của hai tầng trên + node biến đổi / kiểm tra | đồ thị; mối nối Tracking→Form **dựng lại từ đơn** mỗi lần mở |

Quy tắc trích trên mối nối: **`auto` — “Tự nhận theo dòng form”** (1.3.20: dùng chính `reads` của dòng form, nên kéo cột khối chữ vào dòng nào là ra phần của dòng ấy, không phải gõ nhãn; ô một giá trị chỉ được nhận nguyên ô ở dòng vốn đọc cả ô — Nhà sản xuất, Nhà cung cấp, Thông số kỹ thuật), `named` (nhãn trong ô, kể cả song ngữ `Type / Loại :` và nhãn **không có dấu hai chấm** như “Brand Dp Céline”), `sizes` (dòng kích thước), `firstLine`, `technicalMaterial`, `sectionName`, `statedOrigin` (chỉ xuất xứ được ghi rõ), `fallback`, `when: empty` (dự phòng khi nguồn chính trống).
**Soát dây (1.3.21, `src/canvas/linkAudit.js`).** Một dây chỉ có nghĩa khi cả ba cùng đúng: bảng nguồn của nó là **file Tracking + sheet dự án đang trích**, cột ấy có chữ trong file này, và quy tắc trích ra được chữ. Thiếu điều nào thì dây vẫn nằm trên bàn, vẫn có màu, mà ô trong file xuất trống. `auditLinks()` đếm cho từng dây *ra chữ cho bao nhiêu mã* và nói lý do khi bằng 0; nút “Trỏ dây về sheet của Tracking dự án này” (`rebindTrackingSources`) gộp các bảng nguồn lạc về một bảng cho một sheet, dây giữ nguyên cột và ô đích. Đo trên dự án 8443 (bàn chép từ 8091): trước 19/19 dây chết, bản xuất **0** ô có chữ; sau khi trỏ lại 6 dây sống, bản xuất **64** ô có chữ, 13 dây còn lại được kể tên kèm lý do.

Form 8412 có **37 mối nối mặc định**. `Leadtime`, `CO&CQ`, `REMARKS` không đổ vào đâu với form này (form không có dòng tương ứng / dòng bị khoá N/A).

## 5. Form mẫu

- **Dòng tiêu đề form**: dòng có `CONTRACT REF / MỤC HỢP ĐỒNG`, `REQUIREMENTS IN CONTRACT / YÊU CẦU THEO HĐ`, `CONTRACTOR PROPOSAL / ĐỆ TRÌNH`, `EVALUATION / ĐÁNH GIÁ`; cột nhãn `ITEM / MỤC`.
- **Dòng mục**: nhận bằng nhãn — Mô tả chung, Hình ảnh, Thương hiệu, Xuất xứ, Nhà sản xuất, Nhà cung cấp, Loại/Model, Kích thước, Thông số kĩ thuật, Bảo hành, Kiểm tra/thí nghiệm, Đóng gói (8412: dòng 7–18).
- **Ô cam** = câu trả lời của chính form (N/A, "Thỏa thuận hợp đồng/ Contract Agreement"): không ghi đè.
- **Dòng chú thích** "Material Type" / "Applied Location" và **khối so ảnh** ("Phương án theo HĐ" / "Phương án được duyệt") tìm bằng chữ.

## 6. Xuất Form MAT

- Bản sao của form mẫu, **mỗi mã một sheet** (tên sheet = mã), định dạng / độ rộng cột / chiều cao dòng / print setup giữ nguyên template; vùng in theo form mẫu khai.
- **Thứ tự nguồn của một ô**: logic dựng sẵn < bàn mapping (chỉ dòng có mối nối) < sửa tay của người duyệt ở tab Form. Phía đệ trình: bản **đã đồng bộ PMTK** thắng bàn mapping; phía đề bài không bao giờ bị Syncs đụng.
- Ô không có gì → `N/A`. Mục HĐ: tên nhóm ở dòng Mô tả chung (C, D, E cùng ghi), "Thỏa thuận hợp đồng" ở Bảo hành, còn lại N/A.
- **Cột Đánh giá** = câu của nhà thầu (gõ trong Ti-MAT, không có thì cột NOTE của Tracking), lặp xuống mọi dòng có nội dung; dòng trống N/A. Ti-MAT **không bao giờ** tự viết vào cột đệ trình, **không bao giờ ghi "đạt"**.
- Chú thích trên bảng: Material Type = mã + tên; Applied Location = vị trí.
- **Ảnh giữ nguyên byte gốc**: một ảnh thì đặt trong ô (có câu chú thích cache để không ra `#VALUE!`), nhiều ảnh thì nổi. Khung "theo HĐ": hàng cắt từ spec gốc, không có thì ảnh đề bài của Tracking. Khung "được duyệt": ảnh spec gán tay, rồi ảnh spec đặt tên theo mã. Thiếu nguồn thì để trống, không thay ảnh khác.

## 7. Spec gốc

Quét mọi file spec tìm **mã đứng riêng một ô/dòng**, cắt nguyên hàng. Ưu tiên PDF > Excel > Word; một mã có ở hai file thì giữ bản trước và **nói ra**.

**Spec gốc là đề bài (1.3.13).** Hàng bảng spec (đọc theo cột: Details, Location, Comments, Supplier) được dựng lại thành khối “Nhãn: giá trị”, rồi **chính hàm `spec()` của từng dòng MAT** đọc nó — cùng bộ nhãn, cùng quy tắc trích với mọi nơi khác. Thứ tự nguồn của ô đề bài: sửa tay < bàn mapping < **Spec gốc** < cột hợp đồng của Tracking. Spec ghi khác Tracking thì ô đề bài **tô cam**; dòng hai bên sai lệch vẫn **chữ đỏ** (đỏ đè cam — một ô Excel chỉ mang một màu chữ). Một mã có nhiều hàng spec thì **không tự chọn**: đề bài giữ theo Tracking. Chữ spec **không** còn dán kèm ô đệ trình — để cả hai bên thì spec tự làm chứng cho chính nó.

## 8. Tab Form — trợ giúp người duyệt (chỉ trên màn hình)

Mỗi dòng có verdict: Không có yêu cầu · Chưa đệ trình · HĐ để nhà thầu đề xuất (`Propose by contractor` không phải sai lệch) · Chỉ có trong spec · mức trùng từ khoá. Verdict **không vào file xuất**.

## 9. Syncs — Tracking PMTK (giữ như 0.9.x)

- Nhận tiêu đề PMTK bằng bộ chữ cố định (form PMTK chung của nhóm quản lý): Code, Thông tin kỹ thuật, Supplier's Proposal, Supplier's Code, Note…; cột duyệt tìm theo **nội dung** (APPROVED/REJECT); ảnh lấy **cột cuối** (ảnh có chữ ký duyệt).
- Nối với Tracking **theo mã**; chỉ ghi vào đệ trình: chi tiết, nhà cung cấp, thương hiệu (mã NCC đề xuất), ảnh. Mã `…a / .1` là phương án khi mã gốc có thật.
- Xem trước → Áp. Mã trùng khác nội dung, PMTK để trống ô Tracking đang có → **dừng lại hỏi**. Giá trị cũ giữ bên cạnh ("Đệ trình gốc / Đã đồng bộ / So sánh"); bản xuất dùng trạng thái đã đồng bộ.
- Lưu ở `project.pmtkSync` theo mã — nạp lại Tracking không mất.

## 10. Nạp bản Tracking mới (mới trong 1.x)

Chọn Tracking mới cho dự án đã có cấu hình → bảng **Cập nhật Tracking** ở Input. **Chưa bấm Áp thì chưa upload, chưa đổi gì.**

- **Cột** ghép theo tiêu đề cũ ↔ mới theo thứ tự (chịu được chèn, xoá). Tiêu đề đổi chữ là **đoán** → chặn nút Áp tới khi chọn "cùng một cột / hai cột khác". Vai trò mất cột → Ti-MAT đoán cột thay, cũng phải chọn. Cột mới vào **hàng chờ**.
- **Dòng** ghép theo mã; không mã theo tên + STT; còn lại theo nội dung.
- **Đi theo**: vùng, mapping, trường tự thêm, ô sửa tay, node Tracking của bàn mapping, khoá `row-N` trong ghi chú / đánh giá / spec / mã ẩn. Đơn mapping giữ nguyên.
- **Ô sửa tay thắng file mới**; ô nào file mới cũng đổi thì liệt kê, muốn thì tick "lấy file mới". Ô không còn chỗ lưu vào `extract.lostEdits`.
- **Cập nhật cả cột đề bài** (đây là chính file Tracking gốc).
- Ảnh ít đi (ví dụ đổi sang CSV) → một câu cảnh báo số ảnh sẽ mất.
- "Nạp như Tracking khác (bỏ cấu hình cũ)" giữ lối cũ; còn < 50 % tiêu đề cũ thì Ti-MAT gợi ý lối này. Lịch sử ở `extract.trackingUpdates`.

## 11. Double check

Đặt bản vừa xuất cạnh một file MAT khác (bản duyệt trước, bản đồng nghiệp). Đọc cả hai **theo chữ tiêu đề và nhãn dòng**, nêu từng khác biệt kèm cả hai giá trị; **không phán bên nào đúng**.

## 12. Dữ liệu và an toàn

- `data/timat-projects.json` (dự án, cấu hình, sửa ô, spec), `data/uploads/<dự án>/<loại>/` (file nguồn thật), `data/.backups/` (giữ 60 bản).
- **Không mở app ở hai tab / cửa sổ**; không sửa store JSON khi app đang mở.
- Bản desktop: lần cài đầu copy dữ liệu seed vào `%APPDATA%\Ti-MAT\workspace\data`; **các lần cập nhật không copy đè**. Trước mỗi lần cài, store được chụp (giữ 12 mốc), quay lại bản cũ được.

## 13. Kiểm và số đo (12/09/2026)

| Kiểm | Kết quả |
| --- | --- |
| `npm.cmd run build` | qua |
| `node tools/smoke-rules.mjs` — đơn mapping | 20/20 |
| `node tools/smoke-csv.mjs` — CSV/TSV đi hết đường tới file xuất | 52/52 |
| `node tools/smoke-tracking-update.mjs` — nạp REV, trên cấu hình thật dự án 010 | 32/32 |
| `node tools/smoke-update.mjs` — cơ chế cập nhật | 23/23 |
| `node tools/measure-csv.mjs` — 8412 ghi ra CSV như Excel | CSV UTF-8 & UTF-16: 70/70 mã, **0/19.810 ô xuất khác** .xlsx; ANSI 1258: 14 ô khác, đều do `≥` mất khi lưu |

REV giả (chèn cột, đổi tên cột, +2 / −1 mã, sửa 3 ô): bàn mapping cho giá trị y hệt ở mọi vật liệu không đổi; file xuất chỉ khác đúng sheet có ô đổi. Thử trên giao diện trong **bản sao sandbox**: REV09 CSV → 71 vật liệu, 37 liên kết, store ghi đúng.
**Chưa thấy tận mắt**: đường nối trên bàn mapping sau khi áp REV (khung trình duyệt của Claude không hiển thị). Chưa chạy lại hai smoke chạy bằng Electron (`smoke-mapping`, `smoke-export-print-area`).

## 14. Chưa có trong bản này

- Bàn mapping **dạng bảng form** (tiêu đề Tracking → ô của form, ô khoá mặc định nhưng chỉnh được, hàng chờ) — việc kế tiếp.
- Syncs **linh động** (giữ bộ tiêu đề PMTK làm mặc định nhưng chỉnh được; chỉ đổ vào Đệ trình + Khác).
- Đầu vào PDF có bảng, bảng Word, ảnh scan.
- Còn trái nguyên tắc: màu thắng chữ khi chia vùng; ô cam nhận bằng mã màu; **ba** bộ đọc form riêng (bàn mapping, bộ xuất, Double check).
- CSV mất chữ ở ô gộp dọc (chưa đo — 8412 không có); `.txt` của Excel chưa nhận; ô sửa tay vẫn *lưu* bằng toạ độ (chỉ tra lại lúc nạp REV); test node dựa `@xmldom/xmldom` có sẵn qua electron-builder.

## 15. Phát hành bản cập nhật — ✅ đã phát hành 1.0.0 ngày 12/09/2026 (sau khi duyệt)

> `D:\Ti-MAT-Update\Ti-MAT Setup 1.0.0.exe`, sha256 `fbf402dfddd33c682b333652895ca22b061852bbc2fdd214e39eeb9b34aa1f7f`.
> Đối chiếu với app đang cài 0.9.7: không file nào mất (ngoài 2 file trình gỡ cài sinh lúc cài), mọi nhóm cùng số file và dung lượng.
> Còn lại: bước 2 (commit) — build được đóng từ thư mục làm việc chưa commit.

**Đề xuất số phiên bản: `1.0.0`** — bản đầu của dòng 1.x, đổi hành vi nạp lại Tracking.

**Nháp ghi chú** (sẽ vào `updates/notes.json` → hiện trong bảng cập nhật của app):
1. Tracking đọc thêm CSV / TSV (UTF-8, UTF-16, ANSI tiếng Việt). Bảng mã và dấu phân cách nào là Ti-MAT đoán thì màn hình ghi rõ; file không đọc được thì báo nguyên nhân.
2. Nạp bản Tracking mới cho dự án đã có cấu hình không còn xoá mapping, đơn mapping và ô sửa tay: Ti-MAT so tiêu đề cũ ↔ mới, bày bảng xem trước (mã đổi / mới / không còn, cột mới / mất, ô sửa tay mà file mới cũng đổi), bấm Áp mới cập nhật.
3. Sheet không tô màu và CSV: nhận được khối Khác (Leadtime, CO&CQ, Remarks, Note/Đánh giá) theo tên cột, nên cột Đánh giá của hồ sơ xuất không còn ra toàn N/A.
4. Đổi sang định dạng không mang ảnh thì được báo trước số ảnh sẽ mất.

**Các bước** (theo `docs/TIMAT-DESKTOP-UPDATE.md` và luật build sau sự cố 0.9.7):
1. Anh duyệt tài liệu này; nên thử một REV Tracking thật trong app trước.
2. Anh commit `dev/1.x` (và quyết gộp về `master` / gắn tag `v1.0.0` hay không).
3. Tăng `version` trong `package.json` → `1.0.0`; ghi ghi chú vào `updates/notes.json`.
4. `npm.cmd run build` + bốn smoke node ở mục 13.
5. `npm.cmd run dist:win` → `%USERPROFILE%\Downloads\Ti-MAT-release`.
6. **Đối chiếu từng file `win-unpacked` với app đang cài** (`D:\Ti-MAT`) — bản 0.9.7 đầu thiếu 20 MB chỉ bắt được nhờ bước này.
7. Đặt `Ti-MAT Setup 1.0.0.exe` + `timat-update.json` vào `D:\Ti-MAT-Update`; app tự thấy bản mới.

## 16. 1.1.0 — form ô vàng (RFA), bản thử

> Đã đặt vào `D:\Ti-MAT-Update`: `Ti-MAT Setup 1.1.0.exe`, sha256 `37127c21a09d6a7ae1e62a3a06dfc9a94f430e143f0ccb25e90cb4631f828698`, 7 dòng ghi chú.
> Đối chiếu với app đang cài 1.0.0: không file nào mất ngoài 2 file trình gỡ cài; mọi nhóm cùng số file và dung lượng. Build từ thư mục làm việc **chưa commit**.

Nguyên tắc chung (user 12/09): mapping từ Tracking về form đã cung cấp **có kiểm soát** — không phải nối lại mỗi lần có file mới.

**Hai loại form.** Form có dòng tiêu đề Requirements / Contractor proposal là form bảng MAT → đi đúng đường 1.0.0, không đổi gì (đo lại 8412: 70/70 bản ghi y hệt). Không có bảng ấy mà có ≥ 3 ô tô vàng → **form ô vàng**. Ô Form chỉ nhận Excel.

**Ô vàng = ô nhận giá trị.** Nhãn của ô: ô chữ kết thúc bằng ":" gần nhất bên trái, cùng dòng; không có thì nhìn lên cùng cột — gặp một ô vàng khác thì đây là **ô nối tiếp** của ô ấy (D17–D20 dưới D16). Nhãn quy về trường: Hồ sơ số, Ngày đệ trình, Ngày trả, Mã vật liệu, Tham khảo tiêu chuẩn, Vị trí sử dụng, Loại/Code, Nhà cung cấp, Chủng loại, Theo HĐ & BOQ, Kích thước, Nhà sản xuất, Xuất xứ.

**Công thức theo trường, không theo địa chỉ ô.** Mặc định:

| Ô | Công thức | Ghi chú |
| --- | --- | --- |
| Mã vật liệu | `{code}` | ô mã không phải mã chuẩn → cảnh báo |
| Loại/Code | `{p.colour}_{p.productCode}` | PR-TL-01 → `Grey/ Xám_612ST26993N` như PDF đề bài |
| Nhà cung cấp | `{p.brand}` | Firm của Supplier, bỏ "OR EQUIVALENT" |
| Chủng loại | `{p.description}` | |
| Kích thước | `{p.sizeFull}` | ghép độ dày khi Tracking có |
| Vị trí sử dụng | `{loc}` | song ngữ **một ô**, "EN / VI" |
| Theo HĐ & BOQ | `{boq}` | cột Tracking do người dùng điền; trống → người đệ trình điền |
| Số hồ sơ, Ngày đệ trình | người đệ trình điền | để nguyên như form master |
| Ô nối tiếp | không đổ | |

Sửa từng ô trên bàn mapping (kéo thả / bấm trường, hoặc gõ công thức); lưu vào `extract.slotRecipes` của dự án; **Lưu thành đơn / Áp đơn** mang sang dự án khác. Bàn mapping liệt kê đủ trường của mọi file: 25 cột Tracking nguyên ô, trường tách từ Details / Supplier hai bên, trường của spec gốc.

**Xuất.** Mỗi mã một sheet (ô Tracking gom nhiều mã → mỗi mã một sheet), sheet là bản chép XML của sheet master: định dạng, logo trong ô, khổ in giữ nguyên từng byte; chỉ ô vàng được ghi chữ. Trạng thái ô: khớp · **cảnh báo** · người đệ trình điền · thiếu · không đổ. Cảnh báo vẫn điền giá trị nhưng **chữ đỏ đậm 9C0006 trên nền của master** — khi: giá trị tách theo mẫu (số nhãn ≠ số dòng), lệch spec gốc, spec ghi trùng mã, ô mã không chuẩn. Ti-MAT không tự chọn.

**Tracking.** Vùng đọc theo băng-rôn gộp ô phía trên tiêu đề (chữ thắng màu); khối chung = dãy cột nhận dạng đầu bảng. Cột mã / STT theo nội dung (8400: cột "Code" A là 100% số → STT; "Code/Mã" B 100% mã). Cột Details toàn nhãn + cột kế bên = cặp nhãn–giá trị. Dòng "PT │ 165" là dòng nhóm. Cấu hình cũ lấy nhầm cột mã → thanh báo + nút **Nhận lại theo tiêu đề**, không sửa ngầm.

**Spec gốc.** Đếm cột trên dòng tiêu đề bảng (No. │ Code/Mã │ Ref Image │ Details │ Location │ Comments │ Supplier │ REV); chỉ nhận mã nằm trong cột Code/Mã; ảnh đặt tên theo mã; mã ghi ở hai hàng thì báo. Với form ô vàng ảnh **không xuất** — chữ trong hàng spec đối chiếu với Tracking (so theo từ, bỏ dấu, bỏ "Refer to drawing" / "OR EQUIVALENT"). Trang không có tiêu đề bảng giữ cách cắt cũ (spec 8412 vẫn 3/3 mã).

**Số đo 12/09 (dự án 001, 8400):**

| | |
| --- | --- |
| Tracking | tiêu đề dòng 7 · vùng A–C │ D–G │ H–K │ L–Y · 165 dòng vật liệu → **226 sheet** (96 từ ô nhiều mã) |
| Ô mã không chuẩn | 10 (9 "Air Grilles", "R-FA-03 (ĐANG ĐỀ XUẤT + B)") → cảnh báo |
| Spec RNSVN | 34 hàng, 32 mã (đủ trong Tracking), 1 hàng không mã, R-PT-01 trùng |
| Ô cảnh báo khi xuất | **182 ô / 105 sheet**: Chủng loại B18 102 · Loại/Code B16 45 · Kích thước B20 16 · Mã A14 10 · Vị trí D16 5 · NCC B17 4 |
| Kiểm | `smoke-rfa` 44/44 · `smoke-rules` 20/20 · `smoke-csv` 52/52 · `smoke-tracking-update` 32/32 · `smoke-update` 23/23 · Electron `smoke-spec-pdf`: 8412 3/3, RNSVN cắt đúng hàng + báo trùng, không cắt số |
| Hồi quy 8412 | vùng, mapping, 70 bản ghi y hệt bản trước (0 khác) |
| Thử giao diện (sandbox) | cấu hình sai kiểu 1.0.0 → thanh báo → "Nhận lại theo tiêu đề" → 226 vật liệu; bàn mapping, tab Form, tab Spec, Lưu thành đơn chạy, 0 lỗi console |

Sửa kèm khi thử: `ExtractStage` chưa nhận `setNotice` nên Lưu / Áp / Bỏ đơn mapping ném lỗi từ 1.0.0; spec trang có bảng cắt theo khung hàng khi đường kẻ không đủ; "mã" chỉ là số không bao giờ được tìm trong spec.

### 1.1.1 — bản vá (13/09)

> Đã đặt vào `D:\Ti-MAT-Update`: `Ti-MAT Setup 1.1.1.exe`, sha256 `933933a6b6c44bca7d3ee3653664ba31ce282cfe58fbafc69cbf6fc44d640b13`, 5 dòng ghi chú. Đối chiếu với app đang cài 1.1.0: không file nào mất ngoài 2 file trình gỡ cài.

- **Bàn nối** thay cho danh sách: dây nối trường nguồn → ô vàng, màu theo trạng thái ô ở mã đang xem; kéo thả để nối thêm (Alt: thay hết), bấm dây để xem đường dẫn / gỡ. Mỗi ô ghi đường dẫn "cột Tracking › bước tách" (vd. B16 ← cột I › Colour + cột I › Mã sản phẩm).
- **Syncs** ở tab Tracking nhận cả bản Tracking mới: tiêu đề trùng ≥ 50% với Tracking đang dùng → cùng luồng nạp REV (xem trước, giữ ô sửa tay, cập nhật cả đề bài, Áp mới upload). File PMTK vẫn chỉ đổ phần đệ trình. Không phải cả hai → báo rõ, cho chọn "Xem như bản Tracking mới".
- Nạp REV ghép bản ghi theo mã **và dòng** khi mã trùng: nạp lại chính file 8400 → 0 đổi / 0 mới / 0 mất (trước đó báo sai 9 mã đổi chữ).
- Bố cục: hết tràn cột giá trị; bỏ cột trống dành cho Trích lục khi là form ô vàng.

### 1.1.2 (13/09)

> Đã đặt vào `D:\Ti-MAT-Update`: `Ti-MAT Setup 1.1.2.exe`, sha256 `a99830428296ba7b488c61ad715da41c1a053a710eb60093becf1f343e3e4782`, 4 dòng ghi chú. Đối chiếu với app đang cài 1.1.1: không file nào mất ngoài 2 file trình gỡ cài.

- **Ô gom nhiều mã: một sheet, ghi đủ** (thay quyết định "mỗi mã một sheet" của 1.1.0 theo phản hồi user). Ô Mã vật liệu ghi "CR-PT-01 / PR-PT-01 / … / R-PT-01", sheet tên "CR-PT-01 +6", spec đối chiếu theo mọi mã trong ô. Công tắc "Tách ô nhiều mã thành nhiều sheet" giữ lối 1.1.0 cho ai cần. Dự án 001: 165 sheet (bật tách: 226).
- **Syncs / nạp REV so mọi cột của dòng**: cột đã gán báo theo tên trường, cột chưa gán báo theo chữ cái + tiêu đề ("Cột S · MẪU TRÌNH ĐỢT 1", "Cột M · SAMPLE STATUS"). Trước đó chỉ ~15 / 25 cột được so, nên thay đổi ở khối trạng thái mẫu không bao giờ hiện.
- **Lưới Tracking hiện đủ nội dung ô** (bỏ giới hạn 5 dòng).

### 1.1.3 (13/09)

> Đã đặt vào `D:\Ti-MAT-Update`: `Ti-MAT Setup 1.1.3.exe`, sha256 `c78d7dcd96f9ddcc3a09dce80b14f9ef1fcb0cca751b52c45c64400a1d495bb7`, 3 dòng ghi chú. Đối chiếu với app đang cài 1.1.2: không file nào mất ngoài 2 file trình gỡ cài.

- **Trạng thái xuất** (tab Form, cả form RFA lẫn form MAT): bật "Chỉ xuất mã có trạng thái đã chọn", tích một hay nhiều giá trị (APPROVED, trống, …) kèm số mã. Cột trạng thái nhận theo tiêu đề "SAMPLE STATUS / TÌNH TRẠNG MẪU" (bỏ cột có chữ ngày), đổi được. Nút xuất, thông báo, Double check và bảng sheet đếm cùng một tập; mã bị lọc hiện mờ. Dự án 001: M = APPROVED 20, trống 145 → bật lọc APPROVED xuất 20 sheet.
- **Bàn nối**: phóng to / thu nhỏ (40–160%, Vừa khung, Ctrl + lăn chuột) và sơ đồ thu nhỏ — toàn bộ trường ↔ ô vàng trong một khung, bấm để nhảy tới.

### 1.1.4 (13/09) — form master bỏ nền vàng vẫn xuất được

> Đã đặt vào `D:\Ti-MAT-Update`: `Ti-MAT Setup 1.1.4.exe`, sha256 `1d353e5d462a7a70e76965b7a37ebe805b074991c9575a8490333c028ec9ae36`, 2 dòng ghi chú. Đối chiếu với app đang cài 1.1.3: không file nào mất ngoài 2 file trình gỡ cài.

Ô nhận giá trị lấy theo thứ tự tin cậy: **ô vàng** của form master → **bố cục đã lưu** của dự án (lưu mỗi lần đọc được ô vàng; form mới tìm lại theo nhãn và khoảng cách nhãn → ô) → **suy từ nhãn** kết thúc ":" (vùng gộp rộng trống ngay dưới → ô dưới; ô trống bên phải → ô phải; không thì ô trống ngay dưới, kéo xuống cho tới dòng tiêu đề). Hai cách sau được ghi rõ trên bàn nối và trong thông báo xuất. Form bỏ màu của dự án 001: suy ra đúng 13 ô cũ + D7 (Ngày trả — người điền) + B15 (Tham khảo BOQ — không đổ). File xuất theo đúng định dạng form master lưu sau cùng: form không màu thì bản xuất không màu.

### 1.1.5 (13/09) — rà logic sau `v1.1.4`

> Đã đặt vào `D:\Ti-MAT-Update`: `Ti-MAT Setup 1.1.5.exe`, sha256 `058b727116eccbb437ece80a36af5f657836248a4a2cef55b3f737fa8dcdf633`, 4 dòng ghi chú. Đối chiếu với app đang cài (1.1.3): không file nào mất ngoài 2 file trình gỡ cài.

- Dự án mới: cấu hình trích lọc dựng khi chưa có mapping (không phải khi `extract` rỗng); bố cục ô vàng lưu ở cấp dự án (`formSlotLayout`).
- Xuất khi form master chưa đọc xong: bộ xuất tự đọc form, không đi nhầm sang bộ xuất MAT.
- Nạp REV chèn / xoá cột: cột trạng thái xuất và công thức `{col.X}` đi theo tiêu đề.
- Cảnh báo spec của ô nhiều mã ghi "CR-PT-01 +6".

Còn mở (nhỏ): ô "Xem thử mã" với mã trùng luôn chọn dòng đầu; cột trạng thái đoán theo nội dung ở Tracking không có cột STATUS; phép suy ô từ nhãn trên form lạ; mã trùng spec chưa ghi tên file khi nạp nhiều file spec.

## 17. 1.2.0 — đánh giá theo từng dòng MAT (19/09)

Theo MAT mẫu SA-TL04: cột ĐÁNH GIÁ BỞI NHÀ THẦU có **một câu cho mỗi dòng đầu mục**, không phải một câu lặp cả sheet.

| Dòng MAT | Ti-MAT làm gì | Khi xuất |
| --- | --- | --- |
| Hai bên trùng khớp chữ (bỏ dấu, bỏ hoa, bỏ dấu câu) | tự áp mẫu **Tuân thủ spec gốc** | chữ thường |
| Dòng NCC / NSX, cùng tên công ty (khác liên hệ, SĐT, chính tả nhỏ) | coi là trùng khớp → Tuân thủ | chữ thường |
| Hai bên trống | `N/A` | chữ thường |
| Dòng NCC / NSX, tên công ty khác nhau | đề xuất mẫu **Thay đổi nhà cung cấp** — chờ xác nhận | chưa xác nhận: chữ đỏ đậm |
| Dòng ảnh, hai bên có ảnh | đề xuất Tuân thủ — chờ xác nhận (máy không so ảnh) | như trên |
| Lệch khác / chỉ một bên có | chưa có mẫu câu — người dùng chọn | câu dự phòng, chữ đỏ đậm |

- **Xác nhận theo lô** (tab Form): sai lệch gom theo loại × dòng MAT; một nút xác nhận cả nhóm, chọn mẫu hoặc sửa câu cho cả nhóm; mở nhóm để quyết riêng từng mã. Xác nhận lưu ở dự án (`rowEvaluations`) kèm dấu nội dung hai bên — Tracking đổi thì xác nhận hết hiệu lực, dòng hiện lại.
- **Mẫu câu**: mặc định "Tuân thủ spec gốc. / Comply with the original specification / ĐẠT / APPROVED" và "Thay đổi nhà cung cấp so với Spec. / Supplier Change from the Specification. / ĐẠT / APPROVED"; sửa và thêm được, dùng chung mọi dự án (kho `eval-templates`).
- **Luật mở rộng được**: `RULES` trong `src/matEvaluation.js` — mỗi luật nêu dòng MAT áp vào, điều kiện, mẫu câu đề xuất. Hiện có đúng một luật (thay đổi nhà cung cấp), theo yêu cầu phát triển có kiểm soát.
- Bỏ qua ô chung chung khi so NCC: "Nhà cung cấp trong nước", "Nhập khẩu", "TTT", "By Contractor", "By Art consultant"… — đo trên 8412, tính chúng là tên thì 29 mã bị báo, trong khi Tracking chỉ ghi đổi NCC cho SA-LM01.
- Chế độ cũ "Một câu cho cả sheet" vẫn chọn được ở đầu bảng.

Đo 8412 (71 mã × 12 dòng): 138 dòng tự Tuân thủ, 417 N/A, 10 dòng đổi NCC (5 mã), 287 dòng lệch chưa có mẫu câu (~20 nhóm).

**Chưa có trong bản thử:** ô tích (Loại hồ sơ / Hạng mục) chưa tự tích; form master hiện tại không có ô Nhà sản xuất / Xuất xứ nên hai trường này không hiển thị (không bị xoá); độ dày chỉ ghép khi Tracking có trường Thickness (PR-TL-01 trên PDF có "dày 9-10mm", Tracking thì không).

### 17.x 1.2.4 — PMTK và bàn mapping (19/09)

- Mã đã đồng bộ PMTK: mỗi ô phía đệ trình chạy dây trên bản PMTK trước; không ra gì thì đọc bù ô Tracking qua cùng quy tắc.
- Không đọc bù khi PMTK đổi nhà cung cấp (so bằng `supplierChange`) — phần đệ trình trong Tracking lúc ấy tả sản phẩm khác.
- Ô Thương hiệu đệ trình: "Mã của NCC" của PMTK thắng.
- Quy tắc `firstLineDrop` ("Dòng đầu, bỏ chữ"). Ghi chú trên dây không điều khiển giá trị.

### 17.y 1.2.7 — cảnh báo sai lệch, spec từ Tracking (19/09)

- Câu cảnh báo: "Thay đổi {vi} so với Spec." / "{en} change from the Specification." / kết luận. `{vi}` = phần trước "/" đầu tiên của ô ITEM trong form (viết thường chữ đầu), `{en}` = phần sau.
- Kết luận = mẫu `conclusion` (mặc định "ĐẠT / APPROVED"), luôn in đậm khi xuất (rich text trong ô).
- Dòng lệch (kind `deviation` hoặc một luật trong `RULES`, mẫu ≠ comply): ô đề bài + đệ trình nền vàng, tiêu đề dòng + đánh giá chữ đỏ — kể cả đã xác nhận.
- So khớp: bỏ dấu, hoa/thường, EQUIV Anh-Việt, nhãn đầu dòng, một vế song ngữ; "N/A" coi là trống.
- Không có Spec riêng: ảnh A20 = dòng của mã trong sheet Tracking đang trích, vùng cột common (trừ STT) + contract theo mapping.
- Ô đồng bộ PMTK sửa tay → bỏ trường PMTK đó; bản sửa thắng.
