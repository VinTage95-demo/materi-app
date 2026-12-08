import fs from 'node:fs';
import path from 'node:path';

/*
 * Đóng dấu manifest đi kèm bản cài, ngay trước khi đóng gói.
 *
 * `updates/latest.json` từng được viết tay một lần cho 0.9.0 rồi nằm im trong
 * repo. Mọi bản cài sau đó đều mang theo nó, nên cơ chế cập nhật cũ đọc ra
 * "0.9.0" và kết luận sai: bản 0.9.2 hỏi "có gì mới không" thì được trả lời
 * "đang ở phiên bản mới nhất (0.9.2)" — nghe như vừa kiểm tra xong, trong khi
 * thật ra nó đang so với một con số bỏ quên từ hai bản trước.
 *
 * Một câu trả lời sai mà nghe như đúng thì tệ hơn không trả lời. Nên manifest
 * đi kèm không còn được viết tay: nó sinh ra từ `package.json` mỗi lần đóng
 * gói, và luôn nói về đúng bản đang được đóng gói.
 */

const root = process.cwd();
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const dir = path.join(root, 'updates');

function notesFor(value) {
  try {
    const all = JSON.parse(fs.readFileSync(path.join(dir, 'notes.json'), 'utf8'));
    return Array.isArray(all[value]) ? all[value] : [];
  } catch {
    return [];
  }
}

const released = new Date().toISOString().slice(0, 10);
const notes = notesFor(version);
const fileName = `Ti-MAT Setup ${version}.exe`;

fs.mkdirSync(dir, { recursive: true });

/*
 * `sha256` để trống có chủ ý: bản này mô tả **chính app đang chạy**, không phải
 * một file để tải về. Điền một chuỗi băm không kiểm được vào đây chỉ tạo cảm
 * giác an toàn giả.
 */
fs.writeFileSync(path.join(dir, 'latest.json'), `${JSON.stringify({
  app: 'Ti-MAT', version, fileName, url: fileName, sha256: '', released, notes,
}, null, 2)}\n`, 'utf8');

fs.writeFileSync(path.join(dir, 'timat-update.json'), `${JSON.stringify({
  app: 'Ti-MAT', version, released, notes, fileName,
}, null, 2)}\n`, 'utf8');

console.log(`updates/ da dong dau ${version} (${notes.length} dong ghi chu)`);
