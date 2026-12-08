# Đơn mapping “8412” — bản chốt 22/09/2026

Đơn đang dùng cho form **8412_SAMR_MAT FORM.xlsx**, dựng từ dự án 001, đã áp 8 lần.
Đây là **phần khác so với mặc định của Ti-MAT**, đúng như app đang lưu. Mặc định vẫn nằm trong `src/matForm.js` (`formRows[].reads`).

Tracking đối chiếu: `8412 - Sofitel Mur Hai Phong-DMVT-REV13.xlsx` · Form: `8412_SAMR_MAT FORM.xlsx`

## Dây nối thêm

| Nguồn Tracking | → Dòng MAT | Cột | Quy tắc | Nhãn / tham số |
|---|---|---|---|---|
| Chi tiết đệ trình (Details) | Loại / Model | Đệ trình | Lấy theo nhãn | type, model, code, loai |
| Chi tiết đệ trình (Details) | Kích thước, chủng loại | Đệ trình | Lọc dòng kích thước |  |
| Yêu cầu kỹ thuật (DETAILS) | Thông số kỹ thuật | Yêu cầu theo HĐ | Lấy theo nhãn | dac tinh, composition, thong so ky thuat, thanh phan cau tao |
| Nhà sản xuất (đề bài) | Nhà cung cấp | Yêu cầu theo HĐ | (không) |  |
| Yêu cầu kỹ thuật (DETAILS) | Nhà sản xuất | Yêu cầu theo HĐ | Lấy theo nhãn | nha san xuat, manufactor, nsx |
| Chi tiết đệ trình (Details) | Nhà sản xuất | Đệ trình | Lấy theo nhãn | nha san xuat, manufactor, nsx |

## Quy tắc đã sửa

| Dây | Quy tắc | Nhãn / tham số | Ghi chú |
|---|---|---|---|
| Yêu cầu kỹ thuật (DETAILS) → Thương hiệu · Yêu cầu theo HĐ | Lấy dòng đầu | brand, thuong hieu, name, ten, code | Không lập lại mã vật liệu (ví dụ: Laminate LK... Bỏ laminate, chỉ lấy LK....) |
| Chi tiết đệ trình (Details) → Thương hiệu · Đệ trình | Lấy dòng đầu | brand, thuong hieu, name, ten |  |
| Yêu cầu kỹ thuật (DETAILS) → Loại / Model · Yêu cầu theo HĐ | Lấy theo nhãn | type, model, code, loai |  |
| Note / Đánh giá → Kích thước, chủng loại · Đánh giá | Lọc dòng kích thước |  |  |
| Chi tiết đệ trình (Details) → Thông số kỹ thuật · Đệ trình | Lấy theo nhãn | dac tinh, composition, thong so ky thuat, thanh phan cau tao | Trả về giá trị theo nhãn |

## Dây đã cắt

- Vị trí → Mô tả chung · Yêu cầu theo HĐ
- Vị trí → Mô tả chung · Đệ trình
- Chi tiết đệ trình (Details) → Mô tả chung · Đệ trình
- Yêu cầu kỹ thuật (DETAILS) → Thương hiệu · Yêu cầu theo HĐ
- Chi tiết đệ trình (Details) → Thương hiệu · Đệ trình
- Nhà sản xuất (đề bài) → Nơi xuất xứ · Yêu cầu theo HĐ
- Nhà cung cấp (đệ trình) → Nơi xuất xứ · Đệ trình
- Nhà sản xuất (đề bài) → Nhà sản xuất · Yêu cầu theo HĐ
- Nhà cung cấp (đệ trình) → Nhà sản xuất · Đệ trình
- Yêu cầu kỹ thuật (DETAILS) → Nhà cung cấp · Yêu cầu theo HĐ
- Chi tiết đệ trình (Details) → Nhà cung cấp · Đệ trình
- Mã vật liệu → Loại / Model · Yêu cầu theo HĐ
- Chi tiết đệ trình (Details) → Loại / Model · Đệ trình
- Chi tiết đệ trình (Details) → Kích thước, chủng loại · Đệ trình
- Yêu cầu kỹ thuật (DETAILS) → Thông số kỹ thuật · Yêu cầu theo HĐ
- Note / Đánh giá → Thời gian bảo hành · Đánh giá
- CO & CQ → CO&CQ / kiểm định · Đệ trình

## Nhãn được hiểu như nhau (1.3.6)

Quy tắc “Lấy theo nhãn” nhận từ đồng nghĩa Anh–Việt, khớp theo **từ trọn vẹn** (xem `LABEL_ALIASES` trong `src/matForm.js`):

| Dòng MAT | Nhãn được hiểu |
|---|---|
| Thương hiệu | brand, thương hiệu, nhãn hiệu, hãng, tên sản phẩm, tên thương mại, name, firm, trademark |
| Mã sản phẩm | code, mã, mã sản phẩm, mã vật liệu, product code, item code, ref, sku |
| Loại / Model | type, model, loại, chủng loại, kiểu, category, phân loại |
| Nhà sản xuất | nhà sản xuất, NSX, hãng sản xuất, nhà máy, factory, maker, producer, manufactor |
| Nhà cung cấp | nhà cung cấp, NCC, đơn vị cung cấp, nhà phân phối, vendor, provider, distributor |
| Nơi xuất xứ | xuất xứ, nơi xuất xứ, nước sản xuất, quốc gia, made in, country of origin |
| Kích thước | kích thước, chủng loại, quy cách, khổ, khổ rộng, khổ giấy, chiều rộng/dài/cao, độ dày, thickness, width, length, height, dimension, chip size, sheet size |
| Thông số kỹ thuật | thông số kỹ thuật, technical data, specification, spec, đặc tính, tính năng, thành phần, thành phần cấu tạo, cấu tạo, chất liệu, material, composition |

**Cố ý không nhận:** “co” (ăn nhầm *Công ty*, *Color*, *Code*), “content” (ăn nhầm *Moisture Content*), “finish”, “tiêu chuẩn”, “định mức phủ”, “độ bền” cho dòng Thông số kỹ thuật — chúng thay cả khối DETAILS bằng một dòng phụ.
