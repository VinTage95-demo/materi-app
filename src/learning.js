import { fold, DETAIL_KINDS, classifyDetailLines } from './fieldParse.js';
import { parseToken, tokenText } from './slotForm.js';

/*
 * Tự học từ lựa chọn của người dùng (1.3.42, user 27/11).
 *
 * "Tính năng này cần được mở rộng khả năng tự học để sau nhiều lần upload dữ
 * liệu có thể tăng tỉ lệ nhận biết chính xác các trường Mã code, loại, size…
 * để gợi ý mapping vào." — và user chọn: **học từ lựa chọn, chỉ gợi ý**.
 *
 * Hai thứ được học, cả hai chỉ từ việc người dùng tự làm:
 *
 *  1. **Cách lấy** (`picks`): ô nào của form (vd. `mat:size.proposal`,
 *     `rfa:size`) đã được lấy bằng phần nào của cột nào (vd. `|kichthuoc` của
 *     cột "Details"). Ghi khi xuất file. Lần sau gặp ô ấy chưa có cách lấy thì
 *     **gợi ý** — bấm Nhận mới áp.
 *  2. **Dòng mẫu** (`lines`): người dùng chỉ thẳng "dòng này là Kích thước" ở
 *     mã mà Ti-MAT nhận sót. Lưu dạng chữ (từ đã bỏ dấu) và dạng hình
 *     ("1200x600x6mm" → "9a9a9a"), không lưu nguyên ô. Chỉ khi dự án bật
 *     "Dùng mẫu đã học" thì bộ nhận dòng mới cộng điểm theo các mẫu này.
 *
 * Mọi thứ nằm trong `data/timat-learning.json` trên máy. Không gửi đi đâu.
 */

export const LEARN_KINDS = ['hoanthien', 'kichthuoc', 'mau', 'hang', 'ma'];
/* Loại nhận bằng chữ (từ quen) và loại nhận bằng hình (mã, số đo). */
const THEO_CHU = new Set(['hoanthien', 'mau', 'hang']);
const THEO_HINH = new Set(['kichthuoc', 'ma']);
/* Người dùng chỉ thẳng một dòng thì đáng 2; một lần xuất file dùng cách lấy ấy thì đáng 1. */
export const TRONG_SO = { chi: 2, xuat: 1 };
const NGUONG = 2;

export const emptyLearning = () => ({ picks: [], lines: [] });

export const lineShape = (l) => String(l ?? '').normalize('NFC').trim()
  .replace(/\p{Lu}+/gu, 'A').replace(/\p{Ll}+/gu, 'a').replace(/\d+/g, '9')
  .replace(/\s+/g, ' ')
  .slice(0, 40);

export const lineWords = (l) => [...new Set(fold(l).split(/[^a-z]+/).filter((w) => w.length >= 3))];

const sachHoc = (model) => ({
  picks: Array.isArray(model?.picks) ? model.picks : [],
  lines: Array.isArray(model?.lines) ? model.lines : [],
});

/** Ghi "dòng này là loại `kind`". Trả về bản mới, không sửa bản cũ. */
export function teachLine(model, kind, line, weight = TRONG_SO.chi) {
  const m = sachHoc(model);
  const text = String(line ?? '').trim();
  if (!LEARN_KINDS.includes(kind) || !text) return m;
  const add = [];
  if (THEO_HINH.has(kind)) {
    const shape = lineShape(text);
    if (/9/.test(shape) && shape.length >= 2) add.push({ kind, type: 'shape', key: shape });
  }
  /* Kích thước chỉ học hình: chữ "Beige/Be" lỡ chỉ nhầm cũng không thành từ khoá kích thước. */
  if (THEO_CHU.has(kind)) lineWords(text).forEach((w) => add.push({ kind, type: 'word', key: w }));
  if (!add.length) return m;
  const lines = m.lines.map((x) => ({ ...x }));
  const bay = new Date().toISOString();
  add.forEach((a) => {
    const co = lines.find((x) => x.kind === a.kind && x.type === a.type && x.key === a.key);
    if (co) { co.count += weight; co.at = bay; } else lines.push({ ...a, count: weight, at: bay });
  });
  return { ...m, lines };
}

/** Ghi một cách lấy đã dùng. `target` là ô form, `source` là tên cột (bỏ dấu). */
export function recordPick(model, { target, source = '', spec = '' }, weight = TRONG_SO.xuat) {
  const m = sachHoc(model);
  if (!target) return m;
  const src = fold(source).trim();
  const picks = m.picks.map((x) => ({ ...x }));
  const co = picks.find((x) => x.target === target && x.source === src && x.spec === spec);
  const bay = new Date().toISOString();
  if (co) { co.count += weight; co.at = bay; } else picks.push({ target, source: src, spec, count: weight, at: bay });
  return { ...m, picks };
}

/**
 * Cách lấy hay dùng nhất cho ô `target`: ưu tiên cùng tên cột, không có thì
 * mọi cột. Trả về null nếu chưa học gì, hoặc cách hay dùng nhất là "cả ô".
 */
export function suggestPick(model, target, source = '') {
  const m = sachHoc(model);
  const src = fold(source).trim();
  const cua = m.picks.filter((x) => x.target === target);
  const tot = (ds) => ds.slice().sort((a, b) => b.count - a.count || String(b.at).localeCompare(String(a.at)))[0] || null;
  const best = tot(cua.filter((x) => x.source === src)) || tot(cua);
  return best && best.spec ? { spec: best.spec, count: best.count, sameSource: best.source === src } : null;
}

/**
 * Bộ chấm điểm cho `classifyDetailLines`: `diem(kind, line)` trả 0 hoặc 6.
 * - Loại nhận bằng chữ: ≥ 60% từ của dòng đã được chỉ cho loại ấy (≥ 2 lần).
 * - Loại nhận bằng hình: hình của dòng đã được chỉ cho loại ấy (≥ 2 lần).
 * 6 điểm vượt ngưỡng nhận (5) nhưng thua dòng có nhãn (12) và dấu hiệu mạnh (8–10).
 */
export function learningScorer(model, nguong = NGUONG) {
  const m = sachHoc(model);
  const chu = new Map();
  const hinh = new Map();
  m.lines.forEach((x) => {
    if (x.count < nguong) return;
    const kho = x.type === 'word' ? chu : hinh;
    if (!kho.has(x.kind)) kho.set(x.kind, new Set());
    kho.get(x.kind).add(x.key);
  });
  if (!chu.size && !hinh.size) return null;
  return {
    size: chu.size + hinh.size,
    diem(kind, line) {
      if (THEO_HINH.has(kind) && hinh.get(kind)?.has(lineShape(line))) return 6;
      if (THEO_CHU.has(kind)) {
        const ws = lineWords(line);
        const biet = chu.get(kind);
        if (ws.length && biet && ws.filter((w) => biet.has(w)).length / ws.length >= 0.6) return 6;
      }
      return 0;
    },
  };
}

/** Bao nhiêu ô nhận ra loại `kind` khi không dùng và khi dùng mẫu đã học. */
export function learnedGain(values, kind, scorer) {
  if (!scorer) return { truoc: 0, sau: 0 };
  let truoc = 0;
  let sau = 0;
  values.forEach((v) => {
    if (!String(v ?? '').trim()) return;
    if (classifyDetailLines(v, null).some((d) => d.kind === kind)) truoc += 1;
    if (classifyDetailLines(v, scorer).some((d) => d.kind === kind)) sau += 1;
  });
  return { truoc, sau };
}

/*
 * Cách lấy đang dùng, đọc ra để ghi khi xuất file. Chỉ ghi phần **có lọc**:
 * "cả ô" là mặc định, học nó chỉ làm loãng gợi ý.
 *
 * RFA: `{col.K|kichthuoc}` ở ô `size` → { target: 'rfa:size', source: tên cột K, spec: '|kichthuoc' }.
 */
export function picksFromRecipes(recipes = {}, labelOf = (k) => k) {
  const out = [];
  Object.entries(recipes || {}).forEach(([field, recipe]) => {
    if (typeof recipe !== 'string') return;
    const target = `rfa:${field.replace(/#\d+$/, '')}`;
    [...recipe.matchAll(/\{([^}]+)\}/g)].forEach((m) => {
      const t = parseToken(m[1]);
      if (!t.filtered) return;
      out.push({ target, source: labelOf(t.base), spec: tokenText('', { line: t.line, ops: t.ops, optional: false }), base: t.base });
    });
  });
  return out;
}

/*
 * MAT: mỗi dây có quy tắc trên bàn mapping. Quy tắc "Lấy một phần" ghi đúng
 * phần ấy; quy tắc khác ghi dạng "@tên:tham số" để gợi ý lại được nguyên quy tắc.
 */
export function picksFromCanvas(canvas) {
  const nodes = canvas?.nodes || [];
  const fields = new Map();
  nodes.forEach((n) => (n.data?.fields || []).forEach((f) => fields.set(`${n.id}::${f.key}`, f)));
  const out = [];
  (canvas?.edges || []).forEach((e) => {
    const rule = e.data?.rule || '';
    if (!rule) return;
    const dich = fields.get(`${e.target}::${e.targetHandle}`);
    if (!dich?.formRow || !dich?.side) return;
    const nguon = fields.get(`${e.source}::${e.sourceHandle}`);
    const arg = String(e.data?.arg || '').trim();
    out.push({
      target: `mat:${dich.formRow}.${dich.side}`,
      source: nguon?.label || String(e.sourceHandle || ''),
      spec: rule === 'pick' ? arg : `@${rule}${arg ? `:${arg}` : ''}`,
    });
  });
  return out.filter((p) => p.spec);
}

/** "@named:type, model" → { rule: 'named', arg: 'type, model' }; phần lọc thường → { rule: 'pick', arg }. */
export function ruleOfSpec(spec) {
  const s = String(spec || '');
  if (!s) return { rule: '', arg: '' };
  if (!s.startsWith('@')) return { rule: 'pick', arg: s };
  const at = s.indexOf(':');
  return at < 0 ? { rule: s.slice(1), arg: '' } : { rule: s.slice(1, at), arg: s.slice(at + 1) };
}

export const kindLabel = (k) => DETAIL_KINDS[k] || k;
