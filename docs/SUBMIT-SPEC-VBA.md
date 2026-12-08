# Luật SUBMIT SPEC đọc từ macro Excel

Đọc trực tiếp từ `Master UPdate.xlsm` bằng `tools/_vba-dump.mjs` (giải mã OLE +
MS-OVBA, không cần mở Excel). Đây là bản ghi **nguyên tắc**, để Ti-MAT làm lại
cùng một việc mà không phải chạy macro.

> Nguồn: `Desktop/SPEC/MASTER TRACKING - VLHT/Master UPdate.xlsm` và
> `Desktop/SPEC/MASTER FUR/Master UPdate.xlsm`.

## Hai bộ master dùng **chung một mã**

`md5` của mã VBA giải ra từ hai file: `8ea6055…afd7` — **giống hệt nhau**,
3.728 dòng, 12 module. `SPEC_TEMPLATE.xlsx` của hai bên cũng cùng hình: 5 sheet
`Bia · BiaLot · GhiChu · MASTER_TEMPLATE · tblVendor`, khối mẫu 39 dòng × 9 cột,
nhãn trong cột A y như nhau. Khác đúng hai chỗ:

| | VLHT | FUR |
|---|---|---|
| Tiêu đề A1 của khối | `ĐẶC ĐIỂM KỸ THUẬT VẬT LIỆU HOÀN THIỆN` | `ĐẶC ĐIỂM KỸ THUẬT` |
| `tblVendor` | 171 dòng | 185 dòng |

Nghĩa là **không có "logic riêng cho FUR"**. Cùng một cỗ máy, khác dữ liệu.
Chỗ "thêm một tấm hình phụ" đã nằm sẵn trong `InsertImage`: nó xử lý ba ảnh —
cột H (chính), cột I (phụ), cột J (ảnh hoặc chữ) — bên nào dùng thì điền.

## Module

| Module | Dòng | Việc |
|---|---:|---|
| `Syncs33` | 1.629 | Đồng bộ |
| `mod_SubmitSpec` | 803 | Đổ Tracking → SPEC |
| `modDesignRow` | 295 | Dòng thiết kế |
| `mod_ClearTracking` | 257 | Dọn Tracking |
| `modDB` | 224 | Kho vendor |
| `frmGroupPicker` | 195 | Chọn nhóm |
| `mod_Tem` | 150 | Đổ sang TEM (tem dán) |
| `mod_DeleteRow` · `mod_InitGroup` · `mod_AddRow` | 164 | Thao tác dòng/nhóm |

## `SUBMIT_SPEC` — xương sống

1. Nguồn là sheet **`TRACKING`** của chính workbook master.
2. Mở `SPEC_TEMPLATE.xlsx` **cạnh file master**, chép **toàn bộ sheet** sang một
   workbook mới, rồi đóng template.
3. Điền bìa: `BiaLot!B8 ← TRACKING!B7`, `BiaLot!B9 ← TRACKING!A7`.
4. Duyệt `TRACKING` từ **dòng 12** tới dòng cuối:
   - **Dòng NHÓM** — cột A có chữ **và** cột B trống → nhân một bản
     `MASTER_TEMPLATE` thành sheet mới, đặt tên theo nhóm (làm sạch, tránh
     trùng), `itemIndex = 0`, rồi điền đầu trang.
   - **Dòng VẬT LIỆU** — cột B có chữ → `itemIndex += 1`, đổ một **khối**.
5. Ẩn `MASTER_TEMPLATE` (`xlSheetVeryHidden`).
6. Lưu `SPEC_<A7>_<B7>_<yymmdd>_<REV>.xlsx` cạnh file master.
   `REV` cắt từ `TRACKING!F8` kể từ chữ `REV`; không thấy thì `REV00`.

## Khối một vật liệu

Hằng số: `BLOCK_START = 5`, `BLOCK_END = 18` → **cao 14 dòng**.
`baseRow = 5 + (itemIndex − 1) × 14`. Từ vật liệu thứ hai trở đi: copy nguyên
`A5:F18` dán xuống `baseRow`, **chép lại chiều cao từng dòng** (dán thường không
mang chiều cao, khối sẽ méo).

Đổ dữ liệu — toạ độ tính theo `baseRow`:

| Ô đích | Lấy từ | Nhãn trong khối mẫu |
|---|---|---|
| `A + 0` | tên sheet (tên nhóm) | — |
| `F + 1` | `TRACKING` cột **B** | `MÃ SỐ` |
| `B + 1` | cột **C** | `CHỦNG LOẠI` |
| `B + 2` | cột **F** | `SỐ HIỆU` |
| `B + 3` | cột **E** | `KÍCH THƯỚC` |
| `B + 4` | cột **D** | `HOÀN THIỆN` |
| `B + 5` | cột **G** | `NHÀ CUNG CẤP` |
| `B + 10` | `GetPositions()` | `VỊ TRÍ` |
| `B + 13` | *xoá sạch* | `GHI CHÚ` |

Ảnh: cột **H** → dòng `baseRow + 3`, cột **I** → `baseRow + 12`, cột **J** →
`baseRow + 13` (ảnh hoặc chữ). Hình được đặt lọt trong khối, chừa lề 3 point.

## `GetPositions` — ma trận "X" thành danh sách

Đây là phép biến đổi Ti-MAT **chưa có**:

- Tên khu lấy ở cột **K** của dòng vật liệu.
- Duyệt cột **12 → cột cuối** (đo theo dòng 10). Ô nào là `X` thì lấy **tiêu đề
  ở dòng 10** của cột ấy.
- Ghép: `khu_vịTríĐầu, vịTrí2, vịTrí3…` — chỉ vị trí đầu mới gắn tên khu.

Tức là một **vùng cột có tiêu đề là giá trị**, còn ô chỉ đánh dấu có/không.

## Đầu trang mỗi sheet nhóm

| Ô | Lấy từ |
|---|---|
| `B2` | `TRACKING!B7` |
| `B3` | `TRACKING!A7` |
| `F2` | ngày hôm nay, `yymmdd` |
| `F3` | `GetRevision()` |

## Chỗ va với nguyên tắc của Ti-MAT

Macro neo **bằng toạ độ** (`A5:F18`, `baseRow + 3`). Kim chỉ nam của Ti-MAT là
neo **bằng tiêu đề / vai trò**, vì toạ độ lệch một dòng là cả hồ sơ lệch theo.
May là khối mẫu có sẵn nhãn ngay cột A — `CHỦNG LOẠI`, `SỐ HIỆU`, `KÍCH THƯỚC`,
`HOÀN THIỆN`, `NHÀ CUNG CẤP`, `VỊ TRÍ`, `THÔNG SỐ KỸ THUẬT`, `GHI CHÚ` — nên
đọc khối theo nhãn là làm được, và bền hơn hẳn khi ai đó chèn một dòng vào mẫu.
