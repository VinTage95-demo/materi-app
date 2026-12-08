# Ti-MAT Desktop — cập nhật và quay lại bản cũ

## Cách dùng thường ngày

1. Tải `Ti-MAT Setup <phiên bản>.exe` về **thư mục cập nhật**. Mặc định là
   `D:\Ti-MAT-Update`, cùng thói quen với chỗ Ti-Note đặt bản cài của nó.
2. Mở Ti-MAT. Góc phải thanh tiêu đề hiện chip **`⬆ Bản 0.9.5`**.
3. Bấm chip để mở bảng cập nhật: đang chạy bản nào, app tìm ở thư mục nào, bản
   mới có gì. Bấm **Cập nhật lên …** là xong — app tự chụp store rồi chạy
   installer.

Không phải sửa file JSON nào. **Chính file `.exe` là bản công bố**: số phiên bản
đọc thẳng từ tên file. Muốn kèm ghi chú thay đổi thì đặt `timat-update.json`
cạnh nó:

```json
{
  "version": "0.9.5",
  "released": "2026-09-03",
  "notes": [
    "Vùng in bám theo form mẫu",
    "Mapping không còn lệch giá trị"
  ]
}
```

Đúng định dạng `tinote-update.json` của Ti-Note, nên viết một lần dùng được cho
cả hai app.

## App tìm bản mới ở đâu

Theo thứ tự; chỗ đầu tiên **thật sự tồn tại** sẽ được dùng:

| # | Chỗ | Đặt thế nào |
| --- | --- | --- |
| 1 | biến môi trường `TIMAT_UPDATE_DIR` | dùng khi thử nghiệm |
| 2 | `folder` trong `%APPDATA%\Ti-MAT\update-source.json` | `{ "folder": "E:\\Phat-hanh" }` |
| 3 | `D:\Ti-MAT-Update` | mặc định |
| 4 | `%USERPROFILE%\Downloads\Ti-MAT-release` | chỗ `npm run dist:win` xuất ra |
| 5 | `%APPDATA%\Ti-MAT\updates` | |
| 6 | `updates/` đi kèm bản cài | |

Khi chưa thấy thư mục nào, bảng cập nhật **in ra đúng danh sách này**, nên không
phải đoán mình đã đặt file sai chỗ.

## Bản lưu và quay lại

- **Trước mỗi lần cài** — cả khi cập nhật lên lẫn khi quay về bản cũ — các file
  store JSON trong `data/` được chụp vào `%APPDATA%\Ti-MAT\versions\backups\`.
  Giữ 12 mốc gần nhất.
- `data/uploads/` **không** nằm trong bản chụp: không bản cập nhật nào ghi vào
  đó, và chụp cả nó thì mỗi mốc nặng hàng chục MB nên chẳng ai dám giữ nhiều.
  Giữ được nhiều mốc nhỏ đáng giá hơn một mốc to duy nhất.
- `%APPDATA%\Ti-MAT\versions\history.json` ghi từng lần cập nhật, quay lại,
  khôi phục — kèm bản chụp tương ứng.
- **Quay lại bản cũ**: installer của các bản cũ vẫn nằm trong thư mục cập nhật;
  bảng liệt kê chúng kèm nút *Quay lại bản này*.
- **Khôi phục dữ liệu**: chọn một bản lưu rồi bấm *Khôi phục*. Bản hiện tại được
  chụp lại **trước khi** ghi đè, nên khôi phục nhầm vẫn quay ngược được.

File mang đúng tên nhưng **không phải chương trình Windows** — tải dở, hay lưu
nhầm một trang lỗi thành `.exe` — bị đánh dấu trong danh sách và không được mời
cài. Kiểm bằng hai byte `MZ` mở đầu của mọi file thực thi Windows. Không có
bước này thì Windows trả lời bằng "This app can't run on your PC", một câu
không nói gì về Ti-MAT và không nói người dùng phải làm gì.

## Renderer nói chuyện với tiến trình chính qua đâu

Qua **chính server nội bộ** mà app đã dùng để nạp giao diện: `/api/update/status`
(GET) và `apply` / `rollback` / `restore` / `backup` / `reveal` (POST). Không
dựng thêm preload hay IPC, và không phải mở `contextIsolation`.

Chạy bằng `npm run dev` trong trình duyệt thì các route ấy không tồn tại; chip
và bảng cập nhật tự ẩn thay vì bày ra một nút không bấm được.

## Build installer

```bash
npm.cmd run dist:win
```

Output mặc định:

- `%USERPROFILE%\Downloads\Ti-MAT-release\Ti-MAT Setup <version>.exe`
- `%USERPROFILE%\Downloads\Ti-MAT-release\latest.json`
- `%USERPROFILE%\Downloads\Ti-MAT-release\win-unpacked\Ti-MAT.exe`

Nhớ tăng `version` trong `package.json` trước mỗi bản phát hành — app so phiên
bản bằng chính con số ấy.

## Kiểm nhanh, không cần cài app

```bash
node tools/smoke-update.mjs
```

Dựng một thư mục cập nhật giả rồi kiểm 23 điểm: nhận diện phiên bản từ tên file,
ghi chú gán đúng bản, chặn file rác, chụp và khôi phục store, file nguồn không
bị đụng tới, nhật ký.

## Nguyên tắc dữ liệu

Khi cài lần đầu, app copy dữ liệu seed đi kèm bản build vào
`%APPDATA%\Ti-MAT\workspace\data`. Các lần update sau **không** copy đè nếu thư
mục này đã tồn tại. Nhờ vậy update app không ghi đè hồ sơ, OCR, mapping, fix
note hay upload mà người dùng đã tạo.

## Lưu ý

- Không chỉnh trực tiếp `data/timat-projects.json` khi app đang mở.
- Không mở app ở hai cửa sổ cùng lúc — xem `AGENTS.md` mục 5.
- Nếu output trong OneDrive bị khoá, script xuất installer ra Downloads để
  tránh lỗi rename của Electron Builder.

---

## Phụ lục — cơ chế manifest URL (cũ, vẫn còn)

Menu **Ti-MAT → Kiểm tra cập nhật qua manifest (cũ)**. Dùng khi phát hành qua
một server nội bộ thay vì một thư mục. Ti-MAT đọc manifest JSON theo thứ tự:

1. Biến môi trường `TIMAT_UPDATE_MANIFEST`.
2. File `%APPDATA%\Ti-MAT\update-source.json` (khoá `manifestUrl`).
3. File `updates/update-source.json` đi kèm bản cài.
4. File `updates/latest.json` đi kèm bản cài.

```json
{ "manifestUrl": "https://example.com/timat/latest.json" }
```

```json
{
  "app": "Ti-MAT",
  "version": "0.9.1",
  "fileName": "Ti-MAT Setup 0.9.1.exe",
  "url": "Ti-MAT Setup 0.9.1.exe",
  "sha256": "...",
  "notes": "Nội dung thay đổi hiện cho người dùng."
}
```

`url` có thể là đường dẫn tương đối so với `latest.json`, nên chỉ cần đặt
installer và manifest cạnh nhau trong cùng thư mục hoặc cùng server.
