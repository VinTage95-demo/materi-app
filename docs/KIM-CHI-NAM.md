# Ti-MAT — Kim chỉ nam

Rút ra từ hành trình 0.9 → 1.3.3. Ngắn, để bám theo, không để đọc một lần.

## Nguyên tắc

1. **Đo trước, sửa sau.** Tái hiện trên dữ liệu thật (chỉ đọc), tìm nguyên nhân gốc bằng số đo, sửa, rồi đo lại *toàn dự án* trước/sau.
   "Chưa cập nhật" hiếm khi là dữ liệu cũ — thường là hai nguồn nói khác nhau (PMTK đè Tracking, hai bên dùng nhãn khác nhau, cỡ hiển thị làm lệch toạ độ).

2. **Một sự thật, một đường đi.** Màn hình, bảng xác nhận và file xuất dùng chung một hàm. Hai nơi tự tính riêng thì sớm muộn sẽ nói khác nhau.

3. **Nhận theo tiêu đề và vai trò** — không theo toạ độ, màu hay tên file. Màu chỉ giúp mắt người.

4. **Mặc định + phần chênh lệch.** Không xoá logic cũ. Mọi tuỳ chỉnh (đơn mapping, mẫu câu, đơn mặc định theo loại form) là lớp đè, bỏ được bằng một nút.

5. **Máy đề xuất, người quyết — và máy nói lý do.** Xác nhận gắn với nội dung lúc xác nhận; nội dung đổi thì hỏi lại. Quyết định người bấm thắng đề xuất máy.

6. **So theo nội dung, cứng ở mã số.** Bỏ dấu, hoa/thường, nhãn đầu dòng, đối chiếu Anh–Việt; nhưng mã và số phải khớp tuyệt đối. Khác giá trị thì không được "Tuân thủ". Không chắc thì cảnh báo, không đoán.

7. **Mới hơn thì thắng, có ghi thời điểm.** Sửa tay > đồng bộ > file gốc; nạp sau thắng nạp trước.

8. **Không mất một thao tác nào.** Tự lưu khi đang gõ, chốt mọi thao tác chờ trước khi xuất, không phụ thuộc thời điểm bấm.

9. **Nói đúng sự thật.** Ghi nhớ lựa chọn không phải học máy. Báo rõ điều đã kiểm, điều chưa kiểm, và giới hạn còn lại.

10. **Thử trong điều kiện của người dùng.** Sandbox 100% khác máy người dùng 90%; cửa sổ ẩn làm trình duyệt hãm tác vụ. Lỗi chỉ hiện ở đó thì phải đo ở đó.

## Bất biến

- Không ghi đè file nguồn; ảnh giữ nguyên byte gốc.
- Không tự soạn nội dung đệ trình thay nhà thầu; câu đánh giá lấy từ mẫu người dùng sửa được.
- Không sửa dữ liệu app khi app đang mở; không commit khi chưa được duyệt.

## Quy trình phát hành

Build → smoke → so từng file với bản đang cài → sha256 → thư mục cập nhật → ghi chú (`updates/notes.json`) + nhật ký (`AGENTS.md`) → commit + tag khi được duyệt.

## Hướng đi

Mapping thông minh không giới hạn form: form mới = các dòng đầu mục nhận theo tiêu đề + đơn mặc định theo loại form + đơn mapping xuất/nhập Excel. Mở rộng luật sai lệch và từ điển vật liệu **có kiểm soát** — mỗi luật mới kèm bài kiểm và số đo.
