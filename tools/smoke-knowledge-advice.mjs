/*
 * Đối chiếu tri thức Ti-Vi (1.4.0): đúng khía cạnh, đúng mức, giữ ranh giới dữ
 * liệu (mã, thương hiệu, nhà cung cấp không rời Ti-MAT) và **không ghi gì**.
 * Ti-Vi giả lập bằng fetch giả; dữ liệu mẫu tự dựng, không dùng dữ liệu dự án.
 */
import { pairs, loadKnowledge, knowledgeAdvice, knowledgeContext, materialText, detailLines, codeGroup, forgetKnowledge } from '../src/knowledgeAdvice.js';

let dat = 0; let tong = 0;
const kiem = (ten, got, want) => {
  tong += 1;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) dat += 1;
  console.log(`${ok ? 'OK  ' : 'SAI '} ${ten}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
};

const GROUPS = { TL: 'GẠCH', ST: 'ĐÁ', LM: 'LAMINATE', WD: 'GỖ', VN: 'VÁN LẠNG', GL: 'KÍNH', SS: 'INOX', MF: 'VÁN CÔNG NGHIỆP', MT: 'KIM LOẠI' };
const doanNhom = (chu) => {
  const t = chu.toLowerCase();
  if (/gold/.test(t)) return ['MT', "bảng bí danh không có từ nào, nhưng tri thức nhóm MT có nhắc tới 'gold'"];
  if (/plywood/.test(t)) return ['MF', "khớp 'plywood' → MF"];
  if (/inox/.test(t)) return ['SS', "khớp 'inox' → SS"];
  if (/kính/.test(t)) return ['GL', "khớp 'kính' → GL"];
  if (/laminate|hpl/.test(t)) return ['LM', "khớp 'laminate' → LM"];
  if (/granite|marble|đá/.test(t) && !/vân đá/.test(t)) return ['ST', "khớp 'granite' → ST"];
  if (/porcelain|gạch/.test(t)) return ['TL', "khớp 'porcelain' → TL"];
  if (/veneer/.test(t)) return ['VN', "khớp 'veneer' → VN"];
  if (/gỗ sồi|gỗ tự nhiên/.test(t)) return ['WD', "khớp 'gỗ' → WD"];
  return [null, 'không nhận ra tên vật liệu nào'];
};
const gui = [];
const tivi = ({ ten = 'Ti-Vi', khop = true } = {}) => async (url, init) => {
  const body = init?.body ? JSON.parse(init.body) : null;
  if (body) gui.push(body);
  const ok = (data) => ({ ok: true, status: 200, json: async () => data });
  if (url.endsWith('/tivi/health')) return ok({ status: 'ok', san_pham: { ten }, tri_thuc: { xuat_luc: '2026-09-28T05:21:19+00:00', so_luong: { muc: 878 }, toan_ven: { khop } } });
  if (url.endsWith('/tivi/vat-lieu')) return ok(Object.keys(GROUPS).map((ma) => ({ ma })));
  if (url.endsWith('/tivi/kiem-duyet')) {
    return ok({ muc: body.muc.map(({ chu }) => {
      const [ma, viSao] = doanNhom(chu);
      const ph = ma && /bóng/.test(chu) ? [{ loai: 'luu_y_thi_cong', muc_do: 'nhe', canh_bao: 'Lưu ý thi công — nội dung có "bóng".', can_cu: `Bề mặt bóng (${ma}) lộ vân tay.` }] : [];
      const dong = /takira/i.test(chu) ? 'takira' : /film/i.test(chu) ? 'film' : null;
      return { ma_nhom: ma, ten_nhom: GROUPS[ma] || null, vi_sao: viSao, dong_san_pham: dong, phat_hien: ph };
    }) });
  }
  const m = url.match(/\/tivi\/vat-lieu\/(\w+)$/);
  if (m) {
    return ok({ ma: m[1], ten: GROUPS[m[1]],
      muc: { substitute: m[1] === 'ST' ? [{ content: 'Tấm compact HPL (LM) thay đá khi cần nhẹ; đổi lại không chịu nhiệt.' }] : [] },
      truong_spec: [{ label_vi: 'Bề mặt', required: true }],
      thu_vien_spec: m[1] === 'TL' ? { formats: 'Khổ lớn: 300×600, 600×600, 600×1200 mm.', specs: [{ label: 'Độ hút nước', value: 'Ev ≤ 0,5%' }] } : null });
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

const rec = (key, code, contract, proposal, item = '') => ({ key, code, item, section: '', contract: { details: contract }, proposal: { details: proposal }, review: {} });
const R = [
  rec('a', 'SA-ST01', 'Đá granite tự nhiên 20mm\nThương hiệu: BRANDX', 'Tấm HPL vân đá\nNhà cung cấp: SUPPLIERY'),
  rec('b', 'SA-ST02', 'Đá granite 20mm', 'Tấm laminate bóng'),
  rec('c', 'SA-WD03', 'Laminate vân gỗ bề mặt mờ', ''),
  rec('d', 'SA-TL04', 'Gạch porcelain', 'Gạch porcelain bề mặt bóng\nKích thước: 610x610mm'),
  rec('e', 'SA-VN05', 'Gỗ tự nhiên sồi', 'Veneer sồi'),
  rec('f', 'SA-GL06', 'Kính cường lực 10mm', 'Cabin khung inox 304, kính ghép 10mm'),
  rec('g', 'SA-GL07', 'Kính cường lực 10mm', 'Tấm inox 304 xước'),
  rec('h', 'SA-VN08', 'Veneer sồi', 'Plywood phủ veneer sồi'),
  rec('i', 'SA-ST09', 'Đá granite', 'Màu gold'),
  rec('j', 'SA-ST10', 'Đá granite', 'Tấm đá Takira AFC\nThương hiệu: Takira'),
  rec('k', 'SA-GL11', 'Kính cường lực dán film an toàn', 'Kính cường lực dán film'),
  rec('l', 'SA-GL12', 'Kính cường lực', 'Kính dán film\nType: film\nColor: clear'),
];

/* Ranh giới dữ liệu */
kiem('2.0.01: gửi đủ thương hiệu / nhà cung cấp, xếp sau dòng mô tả', detailLines('Thương hiệu: BRANDX\nĐá granite\nNhà cung cấp: Y\nXuất xứ: Z'), 'Đá granite · Thương hiệu: BRANDX · Nhà cung cấp: Y · Xuất xứ: Z');
kiem('chữ đề bài không chứa mã', materialText(R[0], 'contract').includes('SA-ST01'), false);
kiem('mã nhóm trong mã vật liệu', codeGroup('SA-ST02', new Set(['ST', 'LM'])), 'ST');
kiem('mã không có nhóm trong kho → không đoán', codeGroup('AB-12', new Set(['ST'])), null);

kiem('khổ 3 chiều lấy hai chiều đầu, không cắt số', pairs('1220x2440x0.8mm; 1220 x 2440 x 0,8 mm'), [[1220, 2440]]);

/* Ti-Vi tắt / không phải Ti-Vi / tri thức lệch bản kê */
const tat = await loadKnowledge(R, { fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
kiem('Ti-Vi tắt → off, không gợi ý', [tat.status, knowledgeAdvice(R[0], tat).length], ['off', 0]);
kiem('cổng 8200 không phải Ti-Vi → từ chối', (await loadKnowledge(R, { fetchImpl: tivi({ ten: 'Khác' }) })).status, 'error');
forgetKnowledge();
kiem('tri thức lệch bản kê → không dùng', (await loadKnowledge(R, { fetchImpl: tivi({ khop: false }) })).status, 'error');

forgetKnowledge(); gui.length = 0;
const truoc = JSON.stringify(R);
const kn = await loadKnowledge(R, { fetchImpl: tivi() });
kiem('nối được', kn.status, 'ok');
const daGui = JSON.stringify(gui);
kiem('2.0.01: thương hiệu + nhà cung cấp có đi sang Ti-Vi', ['BRANDX', 'SUPPLIERY'].every((s) => daGui.includes(s)), true);
kiem('mã nội bộ không ghép vào chữ đối chiếu (để khía cạnh "Mã khác nhóm" không tự khớp)', daGui.includes('SA-ST01'), false);

const loai = (r) => knowledgeAdvice(r, kn).map((g) => `${g.kind}:${g.level}:${g.side}`);
kiem('granite → HPL vân đá: khác nhóm, có phương án thay → Nên xem', loai(R[0]).filter((x) => x.startsWith('lechNhom')), ['lechNhom:nen:proposal']);
kiem('khác nhóm có căn cứ thay thế', knowledgeAdvice(R[0], kn).find((g) => g.kind === 'lechNhom').canCu.includes('(LM)'), true);
kiem('lưu ý thi công có căn cứ, mức Tham khảo', loai(R[1]).filter((x) => x.startsWith('thiCong')), ['thiCong:tk:proposal']);
kiem('mã WD nhưng đề bài là laminate vân gỗ → bỏ qua (bề mặt hiệu ứng)', loai(R[2]).filter((x) => x.startsWith('maNhom')), []);
kiem('khổ 610×610 ngoài danh mục → Tham khảo', loai(R[3]).filter((x) => x.startsWith('kho')), ['kho:tk:proposal']);
kiem('gỗ / veneer chồng lấn → không coi là lệch', loai(R[4]).filter((x) => x.startsWith('lechNhom')), []);
kiem('mô tả nhiều vật liệu (cabin kính khung inox) → không coi là đổi vật liệu', loai(R[5]).filter((x) => x.startsWith('lechNhom')), []);
kiem('kính → inox thật sự → Nên xem (suy luận từ khoá, không lên Cần xem)', loai(R[6]).filter((x) => x.startsWith('lechNhom')), ['lechNhom:nen:proposal']);
kiem('cốt plywood phủ veneer: vật liệu đề bài còn trong đề xuất → không báo', loai(R[7]).filter((x) => x.startsWith('lechNhom')), []);
kiem('Ti-Vi chỉ đoán qua chữ hiếm → không báo khác nhóm', loai(R[8]).filter((x) => x.startsWith('lechNhom')), []);
kiem('tri thức không bao giờ ra mức Cần xem', R.flatMap((r) => knowledgeAdvice(r, kn)).some((g) => g.level === 'can'), false);
kiem('mọi gợi ý đều mang nguồn tivi', knowledgeAdvice(R[3], kn).every((g) => g.source === 'tivi'), true);
const nen = knowledgeContext(R[3], kn);
kiem('tri thức nền: nhóm + chỉ tiêu + trường bắt buộc', [nen.ma, nen.chiTieu[0].label, nen.batBuoc], ['TL', 'Độ hút nước', ['Bề mặt']]);
kiem('dòng sản phẩm có trong dòng thương hiệu → hiện', knowledgeContext(R[9], kn).dong, 'takira');
kiem('dòng sản phẩm Ti-Vi đoán từ chữ thường ("film") → không hiện', knowledgeContext(R[10], kn).dong, null);
kiem('chữ dòng sản phẩm chỉ nằm ở dòng "Type:" (không phải hãng) → không hiện', knowledgeContext(R[11], kn).dong, null);
kiem('không sửa bản ghi Tracking', JSON.stringify(R), truoc);

console.log(`\n${dat}/${tong} đạt`);
process.exit(dat === tong ? 0 : 1);
