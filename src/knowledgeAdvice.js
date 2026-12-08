import { fold } from './fieldParse.js';
import { formRows } from './matForm.js';
import { LEVELS } from './specAdvice.js';

/*
 * Đối chiếu với tri thức Ti-Vi / Ti-Note (1.4.0, user 05/12): "Dùng những kiến
 * thức đó làm dữ liệu nền đối chiếu trên nhiều khía cạnh". Cùng một nguyên tắc
 * với Gợi ý từ Spec: **chỉ gợi ý, không thay nội dung**.
 *
 * Tri thức là kho chung của hệ sinh thái: Ti-Note giữ và xuất nó, Ti-Vi
 * (127.0.0.1:8200, chỉ chạy trong máy) đọc tệp xuất ấy và trả lời. Ti-MAT chỉ
 * hỏi. Ti-MAT không lưu tri thức và không ghi gì vào Ti-Vi hay Ti-Note.
 *
 * **Dữ liệu gửi sang Ti-Vi (2.0.01, user 05/12: "không giới hạn dữ liệu tên, mã
 * nhà cung cấp").** Gửi đủ mọi dòng chi tiết, kể cả thương hiệu, nhà cung cấp,
 * mã hàng, xuất xứ: Ti-Vi nhận ra dòng sản phẩm qua tên hãng / mã hàng
 * (`dong_san_pham`), và đó là nền cho phần tự học về nhà cung cấp sau này. Mọi
 * thứ vẫn chỉ đi trong máy (127.0.0.1), và `kiem-duyet` của Ti-Vi không lưu.
 * Dòng có nhãn xếp SAU dòng mô tả: Ti-Vi đọc nhóm theo chữ khớp đầu tiên, nên
 * nhóm vẫn đọc từ mô tả trước, tên hãng chỉ bổ sung.
 * Riêng MÃ VẬT LIỆU NỘI BỘ của Tracking (SA-ST02…) không ghép vào chữ đối chiếu
 * — không phải để giấu: mã ấy chính là thứ đem ra so ở khía cạnh "Mã khác nhóm",
 * ghép vào thì Ti-Vi chỉ đọc lại đáp án mình được mớm.
 *
 * Mọi phát hiện đều tất định và dẫn căn cứ: câu tri thức nguyên văn, hoặc lý do
 * Ti-Vi nhận ra nhóm. Không dùng mô hình ngôn ngữ.
 */

export const TIVI_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TIVI_URL) || 'http://127.0.0.1:8200';

export const KNOWLEDGE_KINDS = {
  lechNhom: 'Đề xuất khác nhóm vật liệu',
  maNhom: 'Mã khác nhóm vật liệu',
  thiCong: 'Lưu ý kỹ thuật / thi công',
  kho: 'Khổ ít gặp',
};

/* Cặp nhóm chồng lấn thật trong nghề: khác mã nhưng không coi là lệch (giống Ti-Note `soi_tracking`). */
const CHONG_LAN = [
  ['ST', 'SS'], ['LM', 'MF'], ['WD', 'VN'], ['MT', 'SS'],
  /* Thêm ở Ti-MAT sau lượt thử dự án thật 05/12: gương là kính tráng bạc ("kính thủy"); sơn nước là một loại sơn. */
  ['MI', 'GL'], ['EP', 'PT'],
];
const lechThat = (a, b) => a !== b && !CHONG_LAN.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/* Bề mặt hiệu ứng (vân gỗ trên tấm, vân đá trên gạch…): đọc ra nhóm gỗ/đá không có nghĩa là vật liệu ấy. */
const HIEU_UNG = /hiệu ứng|hieu ung|\bgiả\b|vân gỗ|van go|vân đá|van da|vân vải|giống gỗ|giong go|wood effect|stone effect|fabric effect|\blook\b/i;

/* Nhãn thương mại / định danh trong khối chi tiết: gửi đủ, nhưng xếp sau dòng mô tả. */
const NHAN_RIENG = /^(thuong hieu|brand|nha san xuat|manufacturer|nha cung cap|supplier|xuat xu|noi xuat xu|origin|made in|country|ma|ma sp|ma san pham|code|model|type|du an|project|vi tri|location|gia|price|don gia|lien he|contact|dien thoai|tel|email|bao hanh|warranty)\b/;
const DAI_TOI_DA = 600;

/* Ti-Vi nhận nhóm bằng bảng bí danh ("khớp 'veneer' → VN") là chắc; các đường đoán khác thì không. */
const chac = (viSao) => /^khớp '/.test(String(viSao ?? ''));
const tuKhoa = (viSao) => String(viSao ?? '').match(/^khớp '([^']+)'/)?.[1] || '';

const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
const row = (key) => formRows.find((r) => r.key === key);
const safe = (fn, ...a) => { try { return fn?.(...a) || ''; } catch { return ''; } };

const coNhan = (line) => line.includes(':')
  && NHAN_RIENG.test(fold(line.split(/[:：]/)[0]).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim());

/* Nhãn nói ra hãng/dòng hàng — chỉ phần giá trị sau dấu ':' mới dùng để xác nhận
 * dòng sản phẩm Ti-Vi đoán (nhãn "Type:", "Color:" tự nó không phải tên hãng). */
const NHAN_HANG = /^(thuong hieu|brand|nha san xuat|manufacturer|nha cung cap|supplier|model|dong san pham|series|collection)\b/;
const nhanLa = (line) => fold(line.split(/[:：]/)[0]).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Chỉ phần giá trị của các dòng hãng / nhà cung cấp / model của một phía. */
const nhanCua = (record, side) => String(record?.[side]?.details ?? '').split(/\r?\n|;/).map((l) => l.trim())
  .filter((l) => l.includes(':') && NHAN_HANG.test(nhanLa(l)))
  .map((l) => l.slice(l.search(/[:：]/) + 1)).join(' ');

/** Mọi dòng chi tiết: dòng mô tả trước, dòng có nhãn (thương hiệu, nhà cung cấp, mã hàng…) sau. */
export function detailLines(text) {
  const lines = String(text ?? '').split(/\r?\n|;/).map((line) => line.trim()).filter(Boolean);
  return [...lines.filter((l) => !coNhan(l)), ...lines.filter(coNhan)].join(' · ');
}

/**
 * Chữ gửi sang Ti-Vi cho một phía của một mã. Phía đề xuất **không** mượn tên
 * nhóm của banner: banner giống nhau ở hai phía, mượn nó là che mất chính chỗ
 * nhà thầu đề xuất khác vật liệu.
 */
export function materialText(record, side) {
  if (!record) return '';
  const parts = side === 'proposal'
    ? [detailLines(record.proposal?.details)]
    : [safe(row('general')?.contract, record), record.item, detailLines(record.contract?.details)];
  const seen = new Set();
  return clean(parts.map(clean).filter((p) => p && !seen.has(fold(p)) && seen.add(fold(p))).join(' · ')).slice(0, DAI_TOI_DA);
}

/** Mã nhóm trong mã vật liệu: chữ cái liền trước số ("SA-ST02" → ST), chỉ khi kho có nhóm ấy. */
export function codeGroup(code, groups) {
  const found = [...String(code ?? '').toUpperCase().matchAll(/([A-Z]{2,3})\s*-?\s*\d/g)].map((m) => m[1]);
  for (let i = found.length - 1; i >= 0; i -= 1) if (groups.has(found[i])) return found[i];
  return null;
}

/**
 * Các đoạn của một mô tả nhiều vật liệu ("cabin kính … khung inox 304 …").
 * Ti-Vi đọc nhóm theo chữ khớp đầu tiên, nên một mô tả hai vật liệu chỉ ra một
 * nhóm. Hỏi từng đoạn thì biết vật liệu đề bài còn có mặt trong đề xuất hay không.
 */
export function segments(text) {
  const seen = new Set();
  return String(text ?? '').split(/\s·\s|[,;()+/]|\s-\s|\bvà\b|\bwith\b/i)
    .map(clean).filter((s) => s.length >= 4 && !seen.has(fold(s)) && seen.add(fold(s))).slice(0, 12);
}

/* Hai chiều đầu của mỗi kích thước: "1220x2440x0.8mm" → 1220×2440 (không cắt nhầm thành 1220×244). */
export const pairs = (text) => {
  const seen = new Set();
  return [...String(text ?? '').replace(/×/g, 'x').matchAll(/(?<![\d.,])(\d{2,4})\s*x\s*(\d{2,4})(?![\d])/gi)]
    .map((m) => [Number(m[1]), Number(m[2])])
    .filter(([a, b]) => { const k = `${Math.min(a, b)}x${Math.max(a, b)}`; return !seen.has(k) && seen.add(k); });
};

const fetchJson = async (fetchImpl, url, body) => {
  const res = await fetchImpl(url, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : undefined);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

const cache = { texts: new Map(), groups: new Map() };

/**
 * Hỏi Ti-Vi cho cả danh sách mã. Không bật được Ti-Vi thì trả `status: 'off'`
 * và Ti-MAT chạy y như chưa có tri thức — không chặn, không báo lỗi to.
 */
export async function loadKnowledge(records, { base = TIVI_URL, fetchImpl = globalThis.fetch } = {}) {
  const out = { status: 'off', note: '', meta: null, groups: {}, byKey: {}, codes: new Set() };
  let health;
  try { health = await fetchJson(fetchImpl, `${base}/tivi/health`); } catch {
    out.note = 'Ti-Vi chưa sẵn sàng — tri thức sẽ tự nối khi Ti-Vi chạy.';
    return out;
  }
  if (health?.san_pham?.ten !== 'Ti-Vi') { out.status = 'error'; out.note = 'Cổng 8200 không phải Ti-Vi — không hỏi.'; return out; }
  if (!health?.tri_thuc?.toan_ven?.khop) { out.status = 'error'; out.note = 'Tri thức Ti-Vi không khớp bản kê — tạm không dùng.'; return out; }
  out.meta = { xuatLuc: health.tri_thuc.xuat_luc, soLuong: health.tri_thuc.so_luong || {}, revision: revisionOf(health) };
  try {
    const list = await fetchJson(fetchImpl, `${base}/tivi/vat-lieu`);
    list.forEach((g) => out.codes.add(g.ma));
    const jobs = [];
    (records || []).forEach((r) => ['contract', 'proposal'].forEach((side) => {
      const text = materialText(r, side);
      [text, ...segments(text)].forEach((t) => { if (t && !cache.texts.has(t)) jobs.push(t); });
    }));
    const unique = [...new Set(jobs)];
    for (let i = 0; i < unique.length; i += 400) {
      const chunk = unique.slice(i, i + 400);
      const res = await fetchJson(fetchImpl, `${base}/tivi/kiem-duyet`, { muc: chunk.map((chu) => ({ chu })) });
      chunk.forEach((text, j) => cache.texts.set(text, res.muc?.[j] || null));
    }
    (records || []).forEach((r) => {
      const entry = {};
      ['contract', 'proposal'].forEach((side) => { const text = materialText(r, side); if (text) entry[side] = cache.texts.get(text) || null; });
      ['contract', 'proposal'].forEach((side) => {
        /*
         * Dòng sản phẩm chỉ nhận khi tên ấy có trong dòng thương hiệu / NCC / mã
         * hàng của chính mã này. Lượt thử 010 (05/12): Ti-Vi gọi cả "film",
         * "color", "series" là dòng sản phẩm — 59/70 mã hiện chữ vô nghĩa; lượt
         * sau còn "type" vì khớp chính nhãn "Type:" → chỉ xét phần giá trị của
         * dòng hãng / NCC / model, và khớp nguyên từ.
         */
        const nhan = ` ${fold(nhanCua(r, side)).replace(/[^a-z0-9]+/g, ' ')} `;
        const dong = [materialText(r, side), ...segments(materialText(r, side))].map((t) => cache.texts.get(t)?.dong_san_pham)
          .find((d) => d && fold(d).replace(/[^a-z0-9]+/g, ' ').trim() && nhan.includes(` ${fold(d).replace(/[^a-z0-9]+/g, ' ').trim()} `));
        if (dong) entry[`${side}Dong`] = dong;
        entry[`${side}Groups`] = [...new Set(segments(materialText(r, side)).map((t) => cache.texts.get(t)?.ma_nhom).filter(Boolean))];
      });
      out.byKey[r.key] = entry;
    });
    const need = new Set();
    Object.values(out.byKey).forEach((e) => ['contract', 'proposal'].forEach((s) => { if (e[s]?.ma_nhom) need.add(e[s].ma_nhom); }));
    for (const ma of need) {
      if (!cache.groups.has(ma)) cache.groups.set(ma, await fetchJson(fetchImpl, `${base}/tivi/vat-lieu/${encodeURIComponent(ma)}`).catch(() => null));
      if (cache.groups.get(ma)) out.groups[ma] = cache.groups.get(ma);
    }
    out.status = 'ok';
    out.note = `Đã nối tri thức Ti-Vi · ${out.codes.size} nhóm`;
  } catch (error) {
    out.status = 'error';
    out.note = `Hỏi Ti-Vi không thành: ${error.message}`;
  }
  return out;
}

/**
 * Dấu phiên bản tri thức Ti-Vi đang phục vụ (thời điểm xuất + số lượng + số tệp).
 * Ti-MAT hỏi định kỳ; dấu đổi nghĩa là có tri thức mới → tự hỏi lại, không cần
 * người dùng bấm. Ti-Vi tắt thì trả `null`.
 */
export function revisionOf(health) {
  const t = health?.tri_thuc;
  if (health?.san_pham?.ten !== 'Ti-Vi' || !t) return null;
  return JSON.stringify([t.xuat_luc || null, t.so_luong || {}, t.toan_ven?.so_tep || 0, t.toan_ven?.khop ?? null]);
}

export async function knowledgeRevision({ base = TIVI_URL, fetchImpl = globalThis.fetch } = {}) {
  try { return revisionOf(await fetchJson(fetchImpl, `${base}/tivi/health`)); } catch { return null; }
}

/** Xoá bộ nhớ tạm — gọi khi người dùng bấm hỏi lại hoặc khi tri thức Ti-Vi đổi. */
export function forgetKnowledge() { cache.texts.clear(); cache.groups.clear(); }

const advice = (record, rowKey, side, kind, level, why, extra) => {
  const r = row(rowKey);
  return {
    id: `${record.key}|kn|${rowKey}|${side}|${kind}|${extra.key || ''}`,
    source: 'tivi',
    row: rowKey,
    rowLabel: String(r?.label || rowKey).split('/')[0].trim(),
    side,
    ask: side === 'proposal' ? 'Nhà thầu đề xuất' : 'Tracking ghi đề bài',
    kind,
    kindLabel: KNOWLEDGE_KINDS[kind],
    level,
    levelLabel: LEVELS[level],
    why,
    canCu: extra.canCu || '',
    tracking: extra.tracking || '',
    spec: '',
  };
};

/**
 * Gợi ý từ tri thức cho một mã. Thuần, chỉ đọc: `kn` là kết quả `loadKnowledge`.
 * @returns {Array} cùng dạng với `specAdvice`, thêm `source: 'tivi'` và `canCu`.
 */
export function knowledgeAdvice(record, kn) {
  if (!record || kn?.status !== 'ok') return [];
  const e = kn.byKey?.[record.key] || {};
  const out = [];
  const de = e.contract; const dx = e.proposal;
  const ten = (m) => `${m.ma_nhom} ${m.ten_nhom || ''}`.trim();

  /*
   * 1. Nhà thầu đề xuất vật liệu khác nhóm với đề bài.
   * Chỉ bỏ qua khi ĐỀ BÀI là bề mặt hiệu ứng (khi ấy nhóm đọc ra từ đề bài không
   * chắc). Đề xuất "HPL vân đá" cho đề bài "granite" thì phải nêu: đó đúng là đổi vật liệu.
   */
  /*
   * Lượt thử dự án thật 05/12 cho thấy hai nguồn báo nhầm, nên có hai điều kiện:
   *  - cả hai phía phải là khớp bí danh chắc ("khớp 'veneer' → VN"); Ti-Vi đoán
   *    qua một chữ hiếm ("'test' trải 4 nhóm", "tri thức nhóm MT có nhắc 'gold'")
   *    thì không đủ để nói nhà thầu đổi vật liệu;
   *  - từ khoá làm nên nhóm đề bài không còn trong đề xuất ("veneer" vẫn có trong
   *    "plywood phủ veneer" — đó là cốt + mặt, không phải đổi vật liệu).
   * Và mức tối đa là Nên xem: đây là suy luận theo từ khoá, không phải lệch đo được.
   * Cần xem để dành cho lệch số đo / mã trên spec.
   */
  const conVatLieuDeBai = (e.proposalGroups || []).some((g) => de?.ma_nhom && !lechThat(g, de.ma_nhom))
    || (tuKhoa(de?.vi_sao) && fold(materialText(record, 'proposal')).includes(fold(tuKhoa(de.vi_sao))));
  if (de?.ma_nhom && dx?.ma_nhom && chac(de.vi_sao) && chac(dx.vi_sao) && lechThat(de.ma_nhom, dx.ma_nhom)
      && !conVatLieuDeBai && !HIEU_UNG.test(materialText(record, 'contract'))) {
    const thay = (kn.groups[de.ma_nhom]?.muc?.substitute || [])
      .map((m) => m.content || m.noi_dung || m)
      .find((c) => typeof c === 'string' && new RegExp(`\\(${dx.ma_nhom}\\)`).test(c));
    out.push(advice(record, 'general', 'proposal', 'lechNhom', 'nen',
      thay
        ? `Đề bài là ${ten(de)}, đề xuất đọc ra ${ten(dx)}. Tri thức có ghi nhận phương án thay thế này — xem đánh đổi ở căn cứ.`
        : `Đề bài là ${ten(de)} (${de.vi_sao}), đề xuất đọc ra ${ten(dx)} (${dx.vi_sao}).`,
      { canCu: thay || '', tracking: materialText(record, 'proposal'), key: `${de.ma_nhom}-${dx.ma_nhom}` }));
  }

  /* 2. Mã vật liệu mang nhóm khác với mô tả đề bài. */
  const maNhom = codeGroup(record.code, kn.codes);
  const maCoTrongDeBai = (e.contractGroups || []).some((g) => maNhom && !lechThat(g, maNhom));
  if (maNhom && de?.ma_nhom && chac(de.vi_sao) && lechThat(maNhom, de.ma_nhom) && !maCoTrongDeBai && !HIEU_UNG.test(materialText(record, 'contract'))) {
    out.push(advice(record, 'general', 'contract', 'maNhom', 'nen',
      `Mã ${record.code} mang nhóm ${maNhom}, nhưng mô tả đề bài đọc ra ${ten(de)} (${de.vi_sao}).`,
      { tracking: materialText(record, 'contract'), key: maNhom }));
  }

  /* 3. Lưu ý kỹ thuật / thi công có căn cứ, mỗi câu tri thức nêu một lần (ưu tiên phía đề xuất). */
  const daNeu = new Set();
  ['proposal', 'contract'].forEach((side) => {
    (e[side]?.phat_hien || []).forEach((p) => {
      if (daNeu.has(p.can_cu) || daNeu.size >= 3) return;
      daNeu.add(p.can_cu);
      const level = p.muc_do === 'nang' || p.muc_do === 'vua' ? 'nen' : 'tk';
      out.push(advice(record, 'technical', side, 'thiCong', level, p.canh_bao,
        { canCu: p.can_cu, tracking: materialText(record, side), key: fold(p.can_cu).slice(0, 40) }));
    });
  });

  /* 4. Khổ đề xuất không có trong danh mục khổ thông dụng của nhóm. */
  const nhom = dx?.ma_nhom || de?.ma_nhom;
  const formats = kn.groups[nhom]?.thu_vien_spec?.formats;
  if (formats) {
    const quen = pairs(formats);
    const size = clean(safe(row('size')?.proposal, record));
    const la = pairs(size).filter(([a, b]) => !quen.some(([x, y]) => (x === a && y === b) || (x === b && y === a)));
    if (quen.length && la.length) {
      out.push(advice(record, 'size', 'proposal', 'kho', 'tk',
        `Khổ ${la.map(([a, b]) => `${a}×${b}`).join(', ')} không có trong danh mục khổ thông dụng của nhóm ${nhom} — có thể là khổ đặt riêng, nên hỏi lại thời gian và hao hụt.`,
        { canCu: formats, tracking: size, key: la.map((p) => p.join('x')).join(',') }));
    }
  }

  const rank = { can: 0, nen: 1, tk: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** Tri thức nền của mã đang xem — để tham khảo trong khung bên phải, không phải gợi ý. */
export function knowledgeContext(record, kn) {
  if (!record || kn?.status !== 'ok') return null;
  const e = kn.byKey?.[record.key] || {};
  const ma = e.contract?.ma_nhom || e.proposal?.ma_nhom;
  if (!ma) return { ma: null, viSao: e.contract?.vi_sao || e.proposal?.vi_sao || 'Không nhận ra nhóm vật liệu từ mô tả.' };
  const g = kn.groups[ma] || {};
  return {
    ma,
    ten: g.ten || e.contract?.ten_nhom || e.proposal?.ten_nhom,
    viSao: (e.contract?.ma_nhom ? e.contract : e.proposal).vi_sao,
    chiTieu: (g.thu_vien_spec?.specs || []).slice(0, 6).map((s) => ({ label: s.label, value: s.value })),
    /* Đủ thư viện spec của nhóm — bảng đối chiếu dùng để soi số đệ trình (2.0.04). */
    specs: (g.thu_vien_spec?.specs || []).map((s) => ({ label: s.label, value: s.value })),
    batBuoc: (g.truong_spec || []).filter((t) => t.required).map((t) => t.label_vi).filter(Boolean),
    /* Dòng sản phẩm Ti-Vi nhận ra qua tên hãng / mã hàng (từ 2.0.01 dòng có nhãn được gửi đủ). */
    dong: e.proposalDong || e.contractDong || null,
  };
}
