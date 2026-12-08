# Đối chiếu: kế hoạch Ti-MAT so với file SPEC macro đã xuất

Đo ngày 2026-10-20, bằng `node tools/_do-doi-chieu.mjs`.

| Thứ | Nguồn |
|---|---|
| TRACKING | `SPEC/8205_CCTM1.xlsm`, sheet `TRACKING`, 2.395 dòng, 188 hình |
| Mẫu | `SPEC/MASTER TRACKING - VLHT/SPEC_TEMPLATE.xlsx` |
| Đích để so | `SPEC/SPEC_8205_Nam Long_Mizuki_CCTM1_260727_REV00.xlsx` |

## Kết quả

| Phép đo | Số |
|---|---|
| Nhóm dựng ra | **27 / 27** |
| Vật liệu | **102 / 102** |
| Ô chữ khớp từng ký tự | **558 / 562 — 99,3%** |
| Hình nổi | **86 / 86** |
| Vật liệu bị bỏ qua | 0 |

Theo trường: `code 102/102 · kind 102/102 · supplier 97/97 · model 83/83 ·
position 98/102 · finish 60/60 · size 16/16`.

Dòng 10 của TRACKING có sẵn hai ô đếm: `A10 = 27`, `B10 = 102`. Chính workbook
tự khai 27 nhóm và 102 vật liệu — khớp với số Ti-MAT dựng ra, không phải tôi
tự cộng.

## Bốn ô lệch, cùng một nguyên nhân

Tên khu ở cột `K` của vài dòng có **dấu cách ở cuối**. Macro ghép thẳng
`areaName & "_" & posName` nên ra `_ CỬA ĐI KHU GYM, YOGA _1`; Ti-MAT cắt dấu
cách nên ra `_ CỬA ĐI KHU GYM, YOGA_1`. Bốn ô: `GL-05`, `GL-06`, `LM-02`,
`LM-03`. Đây là **chỗ khác có chủ ý** — giữ bản sạch, vì dấu cách ấy là rác dữ
liệu, không phải ý người nhập.

## Ba chỗ macro và file đã xuất không ăn khớp nhau

Không phải Ti-MAT lệch — mà bản macro trong `Master UPdate.xlsm` hôm nay **khác
bản đã xuất ra file SPEC kia**:

| Chỗ | Macro hôm nay | File đã xuất |
|---|---|---|
| Chiều cao khối | `BLOCK_HEIGHT = 14` | đo được **13** (khối mở ở 5, 18, 31, 44…) |
| Cột neo hình chính | `Range("B" & row)` | neo ở **cột D** |
| Lệch dòng hình chính | `IMG_MAIN_ROW = 8` → +3 | **+3** ✔ khớp |

Nên Ti-MAT **đo** chiều cao khối từ một file đã xuất, và nhận khai từ ngoài qua
`buildSpecPlan({ blockHeight })`; `plan.heightFrom` nói rõ con số ấy lấy ở đâu.
Đây là con số duy nhất mẫu tự nó không khai được, vì mẫu chỉ có một khối.

## Phát hiện đáng kể nhất: 102 tấm hình phụ macro không thấy

`TRACKING` của `8205_CCTM1.xlsm` có 188 hình:

| Cột | Số hình | Loại |
|---|---|---|
| `H` — Images Hình Ảnh Mẫu | 86 | **hình nổi** (floating shape) |
| `I` — Images 2 Hình Ảnh Mẫu | 102 | **hình trong ô** (`inCell`, "Place in Cell") |

`InsertImage` duyệt `For Each shp In wsSrc.Shapes`. Hình trong ô **không nằm
trong `Shapes`** — nó là giá trị của ô, theo kiểu rich value của Excel mới. Nên
macro không thấy một tấm nào trong 102 tấm ấy, và file SPEC xuất ra có đúng 86
hình. Không báo lỗi, không cảnh báo: mất im lặng.

Đây chính là chuyện "FUR cần thêm một tấm hình phụ trong block" — chỗ đổ đã có
sẵn trong macro (`IMG_SUB_ROW = 17`), hình cũng có sẵn trong TRACKING, nhưng
đường giữa hai đầu bị cắt vì loại hình. `src/xlsx.js` của Ti-MAT đọc được cả
hai loại, nên `plan.groups[].items[].images[].kind` trả `'nổi'` hoặc `'trong ô'`
và chỗ ảnh phụ từ đây mới thật sự chạy.

## Hai mẫu SPEC của VLHT và FUR

Đo bằng `node tools/_do-hai-mau.mjs`: hai file `SPEC_TEMPLATE.xlsx` giống nhau
**từng nhãn, từng offset, cùng 39 dòng, không gộp ô nào**. Lệch đúng hai chỗ:

- dòng 1: `ĐẶC ĐIỂM KỸ THUẬT VẬT LIỆU HOÀN THIỆN` ↔ `ĐẶC ĐIỂM KỸ THUẬT`;
- `tblVendor`: 171 dòng ↔ 185 dòng.

Nghĩa là không cần hai nhánh mã cho VLHT và FUR. Một chỗ đổ ảnh chỉ mở khi
**cả hai bên đều có**: TRACKING có cột nguồn, và mẫu có chỗ neo. Thiếu bên nào
thì bỏ qua chỗ ấy, mọi chỗ khác không đổi.

## Cột E, hai dự án hai tên

| File | Tiêu đề cột `E` | Tiêu đề cột `J` |
|---|---|---|
| `MASTER TRACKING - VLHT/Master UPdate.xlsm` | Thông tin kỹ thuật | Note |
| `8205_CCTM1.xlsm` | Kích thước | Images 3 Hình Ảnh Mẫu |

Macro không quan tâm tiêu đề — nó gọi `Cells(r, "E")`. Ti-MAT gọi theo tiêu đề,
nên `DEFAULT_PAIRS` nhận **danh sách** tên nguồn và lấy cái nào có thật:
`{ from: ['size', 'technical'], to: 'size' }`.

## Khác biệt VLHT ↔ FUR, đo đến cùng: ba thuộc tính ẩn dòng

Phần trên nói hai mẫu giống nhau từng nhãn. Soi tiếp **thuộc tính dòng** thì ra
đúng chỗ khác:

| Dòng trong khối | VLHT | FUR |
|---|---|---|
| 16 | `hidden="1"` | hiện |
| **17 — cao 300pt, chỗ hình phụ** | `hidden="1"` | **hiện** |
| 18 — GHI CHÚ | `hidden="1"` | hiện |

Chỗ đổ hình phụ **vẫn luôn ở đó, cao 300pt**, chỉ bị ẩn ở VLHT. Nên "FUR thêm
một tấm hình phụ trong block" không phải khác bố cục, mà là một cờ ẩn dòng.
Ti-MAT nhân **nguyên khối dòng** của mẫu, nên chiều cao, style, viền và cờ ẩn
đều đi theo: mẫu nào vào thì ra như mẫu ấy, không cần hai nhánh mã.

## Chiều cao khối: sửa lại cho đúng hằng số của macro

`readSpecTemplate` từng tính `lastLabelRow − blockStart + 2` = 15, chừa thêm
một dòng trống. Sai: nhãn cuối `GHI CHÚ` ở dòng 18 **là** dòng cuối của khối,
nên `18 − 5 + 1 = 14`, đúng bằng `BLOCK_HEIGHT` macro gõ cứng. Chừa thêm một
dòng là khối thứ hai lệch xuống một dòng.

## Xuất trọn file bằng Ti-MAT

`node tools/_xuat-spec.mjs` trên `8205_CCTM1.xlsm` + mẫu VLHT:

| Phép đo | Ti-MAT | Macro |
|---|---|---|
| Sheet nhóm | 27 | 27 |
| Vật liệu | 102 | 102 |
| Ô ghi | 772 | — |
| Hình nổi | 86 | 86 |
| **Hình trong ô** | **102** | **0** |
| Chiều cao khối | 14 (của mẫu) | 13 (file cũ) |
| Thời gian ghi | 0,5 giây | — |
| Cỡ file | 45,7 MB | 17,6 MB |

File to hơn vì nó mang **thêm 102 tấm hình** mà bản cũ đánh mất, và ảnh vào gói
không nén lại (PNG/JPEG đã nén sẵn; đo trước đây: nén lần nữa tốn 4,1 giây mà
chỉ bớt 0,1 MB).

Đọc lại chính file vừa xuất: 188/188 hình đọc được, 0 hình lỗi, đo ra 27 sheet
nhóm · 102 vật liệu · khối cao 14, khối mở ở dòng 5, 19, 33. Bốn ô XLOOKUP dịch
đúng theo từng khối (`B10` → `B24` → `B38`), nên mỗi khối tra nhà cung cấp của
chính nó. `calcChain.xml` của mẫu bị gỡ và liên kết trỏ tới nó được dọn — để
lại là Excel từ chối cả gói.

18 lỗi cấu trúc còn lại là **của mẫu**: `Bia` có ô `A12` nằm trong `<row r="11">`.
Cả hai mẫu VLHT/FUR và cả file do chính macro xuất ra đều mang đúng 18 lỗi ấy,
Excel vẫn mở được. Bài kiểm canh chuyện "ghi xong không thêm lỗi nào", chứ
không canh con số 0.

## Hai bộ VLHT / FUR: người dùng chốt, mẫu chỉ đề nghị

Mẫu tự khai bằng **cờ ẩn dòng**: dòng đổ ảnh phụ bị `hidden="1"` nghĩa là bộ
VLHT, để hiện nghĩa là FUR. Nhưng mẫu là thứ người dùng tự sửa, và cùng một
mẫu có thể dùng cho cả hai bộ — nên `guessKieu()` chỉ **đề nghị**, còn lựa chọn
truyền vào `buildSpecPlan({ kieu })` thì thắng.

| Bộ | Chỗ đổ ảnh | Trên hồ sơ 8205 |
|---|---|---|
| VLHT | hình chính, hình ghi chú | 86 tấm · 14,8 MB · file **15,9 MB** |
| FUR | thêm hình phụ | 188 tấm · 44,6 MB · file **45,7 MB** |

Chọn FUR trên một mẫu đang ẩn dòng ảnh phụ thì Ti-MAT **mở đúng dòng ấy** —
nếu không, ảnh đổ vào một dòng vô hình: file nặng thêm mà mở ra không thấy gì.
Mọi dòng ẩn khác giữ nguyên: dòng GHI CHÚ của mẫu VLHT cũng đang ẩn mà vẫn
được đổ chữ vào, ẩn hay hiện là ý của người làm mẫu.

## Dung lượng: 15,9 MB so với 16,8 MB của macro

| | file | ảnh trong gói | ảnh khác nhau |
|---|---|---|---|
| macro xuất | 16,8 MB | 101 | 101 |
| Ti-MAT bộ VLHT | **15,9 MB** | 78 | 78 |

Nhẹ hơn mà **không thiếu gì**. Băm từng tấm thì ra:

- 73 tấm Ti-MAT đổ vào đều là **byte gốc y hệt TRACKING** — không nén lại,
  không hạ phân giải. 5 ảnh sẵn của mẫu giữ nguyên cả 5.
- 0 tấm Ti-MAT có mà macro không có.
- 23 tấm macro có mà Ti-MAT không có: **không tấm nào neo vào sheet nào** trong
  chính file macro. Đó là rác nằm lại trong gói (một tấm 613 KB, một tấm
  237 KB), do Excel để sót khi chép hình.

Năm ảnh to nhất giống hệt nhau ở cả ba file (3,51 / 1,40 / 1,19 / 0,75 /
0,70 MB), nên byte đi thẳng, không qua lần mã hoá nào.

Hai việc đang làm cho file nhẹ đi, và cả hai đều không đụng tới chất lượng:
ảnh trùng byte chỉ lưu **một lần**, và không mang theo ảnh không ai dùng.
