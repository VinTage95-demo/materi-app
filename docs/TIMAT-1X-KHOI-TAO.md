# Ti-MAT 1.x — Phiếu khởi tạo

> Dán nguyên file này làm tin nhắn đầu tiên cho một phiên Claude Code mới trong nhóm việc
> **Material Intelligence PM**.

## Làm ở đâu

- Repo: `C:\Users\Admin\OneDrive\Documents\MAT` — tag `v0.9.7` là bản đang phát hành.
- Làm trên nhánh `dev/1.x` tách từ `master`.
- **Không tự commit** — người dùng commit. Nói tiếng Việt.

## Ti-MAT là gì

Ti-MAT biến bảng Tracking + Spec gốc + form MAT mẫu thành bộ hồ sơ đệ trình vật liệu, mỗi mã một
sheet. Lõi là **mapping**: Tracking chia bốn vùng theo màu tiêu đề (chung / đề bài / đệ trình /
khác), mỗi dòng form đọc từ những trường nào đã khai trong `src/matForm.js`, người dùng chỉnh mối
nối trên bàn mapping và lưu thành **đơn mapping** (`src/canvas/rules.js`) để dùng lại.

## Mục tiêu 1.x — theo lời người dùng

> "…áp dụng cho nhiều định dạng input khác nhau, nhưng về logic cốt lõi vẫn là 1 công cụ chuyên
> nghiệp xử lý mapping dữ liệu. Bằng việc nâng cấp mở rộng phạm vi làm việc & tối ưu trí tuệ khi
> lọc & xử lý thông tin."

Ba việc:

1. **Nhiều định dạng đầu vào.** Hiện Tracking và Form chỉ đọc được họ Excel
   (`.xlsx .xlsm .xltx .xltm`, và `.xls .xlsb` nhưng không có ảnh). Thêm: **CSV/TSV, PDF có bảng,
   bảng trong Word, ảnh scan.**
2. **Giữ nguyên lõi mapping.** Mọi định dạng mới đổ về **đúng cấu trúc sheet mà `readWorkbook`
   trả về** (`src/xlsx.js`), để bốn vùng, bàn mapping, đơn mapping và bộ xuất chạy nguyên xi.
3. **Lọc và xử lý thông minh hơn.** Nhận cột tự động tốt hơn, tách nhãn–giá trị (kể cả song ngữ
   `Type / Loại :`), chuẩn hoá kích thước và đơn vị, báo mâu thuẫn giữa các nguồn. Cái gì là máy
   **đoán** thì hiện rõ là đoán, người dùng duyệt rồi mới vào file xuất.

## Không được phá

Mỗi dòng dưới đây là một lỗi đã thật sự xảy ra. Đủ danh sách ở `AGENTS.md` §3.

- Không tự viết nội dung vào cột đệ trình của nhà thầu; không bao giờ ghi "đạt".
- Không ghi đè file nguồn. Ảnh xuất ra giữ nguyên byte gốc. Không đụng định dạng của form mẫu.
- Định dạng không đọc được thì **nói ra**, không trả về rỗng.
- Không sửa `data/timat-projects.json` khi app đang mở; không mở app ở hai tab cùng lúc — cả hai
  từng làm mất dữ liệu thật.
- Trước khi phát hành bản cài: đối chiếu từng file với app đang cài (bản 0.9.7 đầu thiếu 20 MB,
  chỉ bắt được nhờ bước này).

## Đọc trước

1. `AGENTS.md` — §3 bất biến, §7 nhật ký (dòng trên cùng là mới nhất).
2. `src/xlsx.js` và `src/tracking.js` — nơi định dạng mới sẽ cắm vào.
3. `src/canvas/rules.js` — đơn mapping, và `tools/smoke-rules.mjs` — mẫu test chạy bằng node.

## Việc đầu tiên

Viết bộ đọc **CSV/TSV** trả về đúng cấu trúc sheet như `readWorkbook`, rồi cho nó đi hết đường
cũ: bốn vùng → mapping → xuất form. Test bằng file CSV mẫu tự tạo, chạy bằng node.

CSV là định dạng dễ nhất, nên dùng nó để dựng đường cho định dạng mới. Sau đó mới tới PDF có bảng
và Word.

Xong mỗi định dạng: `npm.cmd run build`, chạy `node tools/smoke-rules.mjs` (phải 20/20), rồi báo
lại bằng số đo trên file thật.
