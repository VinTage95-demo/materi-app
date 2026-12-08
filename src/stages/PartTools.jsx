import React, { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { pickOptions, pickValue, specKind, linesOf } from '../partPick.js';
import { classifyDetailLines, DETAIL_KINDS } from '../fieldParse.js';
import { LEARN_KINDS, learnedGain } from '../learning.js';

/*
 * Mảnh giao diện dùng chung cho "lấy một phần của ô" (1.3.42): form RFA và
 * Bảng form của MAT. Ba mảnh: hàng nút Lấy, gợi ý từ lần trước, và ô "chỉ
 * dòng" khi Ti-MAT nhận sót.
 */

/** Hàng nút Lấy / Theo nội dung, mỗi nút kèm số mã ra chữ trên cả dự án. */
export function PartButtons({ values, current, spec, onPick, compact = false }) {
  const opts = useMemo(() => pickOptions(values, current), [values, current]);
  const tong = values.filter((v) => String(v ?? '').trim()).length;
  const nut = (o) => (
    <button
      key={o.spec || 'ca-o'}
      type="button"
      className={o.spec === spec ? 'is-on' : ''}
      title={`${o.title || o.label}\nra chữ ở ${o.n}/${tong} mã`}
      onClick={() => onPick(o.spec)}
    >
      {o.label}{o.hint ? <em>{o.hint}</em> : null}
      {!compact && <small className={o.n < tong ? 'part-n is-low' : 'part-n'}>{o.n}</small>}
    </button>
  );
  const lay = opts.filter((o) => o.group === 'lay');
  const noiDung = opts.filter((o) => o.group === 'noidung');
  return (
    <div className="slot-pick part-buttons">
      <div className="slot-pick-row"><span className="slot-muted">Lấy:</span>{lay.map(nut)}</div>
      {noiDung.length > 0 && (
        <div className="slot-pick-row">
          <span className="slot-muted" title="Người nhập không giữ thứ tự dòng: Ti-MAT nhận từng dòng theo nội dung (số đo, màu, dấu |, tên vật liệu…)">Theo nội dung:</span>
          {noiDung.map(nut)}
        </div>
      )}
    </div>
  );
}

/** Gợi ý từ những lần xuất trước. Chỉ gợi ý — bấm Nhận mới áp. */
export function LearnSuggest({ suggestion, label, onAccept, onDismiss }) {
  if (!suggestion) return null;
  return (
    <div className="learn-suggest" role="status">
      <Sparkles size={13} aria-hidden="true" />
      <span>
        Gợi ý từ lần trước: <b>{label}</b>
        <small> · đã dùng {suggestion.count} lần{suggestion.sameSource ? ' với cột này' : ''}</small>
      </span>
      <button type="button" className="link-button" onClick={onAccept}>Nhận</button>
      {onDismiss && <button type="button" className="link-button is-mute" onClick={onDismiss}>Bỏ</button>}
    </div>
  );
}

/*
 * Ti-MAT không nhận ra dòng loại `kind` ở mã này: bày các dòng của ô để người
 * dùng chỉ thẳng. Mỗi lần chỉ là một mẫu được ghi vào máy; đủ mẫu thì bật "Dùng
 * mẫu đã học" để bộ nhận dòng dùng chúng cho mọi mã, mọi dự án sau.
 */
export function TeachLines({ raw, spec, onTeach, scorer, learnOn, onLearnOn, values, showToggle = true }) {
  const kind = specKind(spec);
  const thieu = kind && LEARN_KINDS.includes(kind) && String(raw ?? '').trim() && !pickValue(raw, spec);
  const gain = useMemo(
    () => (kind && scorer && !learnOn && values ? learnedGain(values, kind, scorer) : null),
    [kind, scorer, learnOn, values],
  );
  if (!kind) return null;
  return (
    <div className="learn-teach">
      {thieu && (
        <>
          <p>Ti-MAT chưa nhận ra dòng <b>{DETAIL_KINDS[kind]}</b> ở mã này. Dòng nào là {DETAIL_KINDS[kind]}?</p>
          <ul>
            {classifyDetailLines(raw).map((d, i) => (
              <li key={`${i}-${d.text}`}>
                <span title={d.kind ? `Đang nhận là ${DETAIL_KINDS[d.kind]}` : 'Chưa rõ loại'}>{d.text}</span>
                <button type="button" className="link-button" onClick={() => onTeach(kind, d.text)}>là {DETAIL_KINDS[kind]}</button>
              </li>
            ))}
          </ul>
          {!classifyDetailLines(raw).length && linesOf(raw).length === 0 && <p className="slot-muted">Ô trống.</p>}
        </>
      )}
      {gain && gain.sau > gain.truoc && (
        <p className="learn-gain">
          Mẫu đã học nhận thêm <b>{gain.sau - gain.truoc}</b> mã có dòng {DETAIL_KINDS[kind]} ({gain.truoc} → {gain.sau}).
          {' '}<button type="button" className="link-button" onClick={() => onLearnOn?.(true)}>Dùng mẫu đã học cho dự án này</button>
        </p>
      )}
      {showToggle && scorer && onLearnOn && (
        <label className="learn-toggle" title="Dùng những dòng bạn đã chỉ ra (lưu trên máy) khi nhận dòng theo nội dung">
          <input type="checkbox" checked={learnOn} onChange={(e) => onLearnOn(e.target.checked)} />
          Dùng mẫu đã học khi nhận dòng
        </label>
      )}
    </div>
  );
}
