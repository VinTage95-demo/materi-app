import { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileSpreadsheet, Download, AlertTriangle, Image as ImageIcon, EyeOff, Wand2, Undo2, Eraser, Settings2,
} from 'lucide-react';
import { readWorkbook, releaseWorkbook, trackingSheetFilter, pickDataSheet } from '../xlsx.js';
import { fetchFile } from '../store.js';
import { readSpecTemplate, imageAnchors, guessKieu } from '../specTemplate.js';
import { buildSpecPlan, KIEU } from '../specPlan.js';
import {
  readSourceFields, readTargetFields, autoLinks, resolveLinks, planMap, planCoverage, projectOf,
} from '../specMap.js';
import { writeSpecWorkbook } from '../specWrite.js';
import SpecBoard from './SpecBoard.jsx';

/*
 * Đổ Tracking ra hồ sơ SPEC.
 *
 * Việc này trước nay làm bằng macro `SUBMIT_SPEC` trong file .xlsm. Ở đây làm
 * bằng mapping: Ti-MAT đọc ra Excel A có những trường nào, Excel B có những ô
 * nào, và **người dùng quyết định** trường nào đổ về đâu trên bàn nối. Bàn được
 * nối sẵn theo tên để lần đầu đã ra đúng; dây là thứ duy nhất điều khiển file.
 *
 * Màn hình này **nói trước khi làm**: xem thử từng vật liệu, đếm từng ô sẽ có bao
 * nhiêu dữ liệu, rồi mới có nút xuất.
 */

const CHO_ANH = { main: 'Hình chính', sub: 'Hình phụ', note: 'Hình ghi chú' };

/*
 * Bản đã đọc của lần vào gần nhất. Tháo chặng rồi quay lại không phải tải lại
 * nguyên tệp; khoá gồm cả phiên bản tệp nên nạp REV mới vẫn đọc lại đúng.
 */
const daDoc = { key: '', value: null };

function Hang({ label, value, hint }) {
  return (
    <div className="pour-stat">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

/** Thẻ xem thử: một khối hồ sơ của đúng vật liệu đang chọn, kèm ảnh thật. */
function XemThu({
  plan, targets, coverage, items, pick, onPick, imageAt,
}) {
  const [anh, setAnh] = useState([]);
  const item = coverage.item;

  useEffect(() => {
    let huy = false;
    const urls = [];
    (async () => {
      const ra = [];
      for (const a of item?.images || []) {
        const goc = imageAt(a.sourceRow, a.sourceCol);
        if (!goc) continue;
        await goc.load?.();
        if (huy) return;
        if (!goc.blob) continue;
        const url = URL.createObjectURL(goc.blob);
        urls.push(url);
        ra.push({ slot: a.slot, url, kind: a.kind });
      }
      if (!huy) setAnh(ra);
    })().catch(() => {});
    return () => { huy = true; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [item?.source, plan]);

  return (
    <aside className="pour-preview">
      <label className="pour-xem">
        Xem thử vật liệu
        <select value={pick ?? ''} onChange={(event) => onPick(Number(event.target.value))}>
          {items.map((it) => <option key={it.source} value={it.source}>{it.code} · {it.group}</option>)}
        </select>
      </label>
      <dl className="pour-block">
        {targets.filter((t) => t.kind !== 'image').map((t) => {
          const v = coverage.giaTri.get(t.key) || '';
          return (
            <div key={t.key} className={t.kind === 'auto' ? 'is-auto' : ''}>
              <dt>{t.label}</dt>
              <dd className={v ? '' : 'is-empty'}>{t.kind === 'auto' ? 'tự tra khi mở Excel' : (v || '—')}</dd>
            </div>
          );
        })}
      </dl>
      {anh.length > 0 ? (
        <div className="pour-thumbs">
          {anh.map((a) => (
            <figure key={a.slot}>
              <img src={a.url} alt={CHO_ANH[a.slot]} />
              <figcaption>{CHO_ANH[a.slot]} · {a.kind}</figcaption>
            </figure>
          ))}
        </div>
      ) : <small className="pour-noimg">Vật liệu này không có ảnh ở các cột đã nối.</small>}
    </aside>
  );
}

export default function SpecPour({
  activeProject, projects = [], patchProject, setNotice, downloadBlob,
}) {
  const [state, setState] = useState({ phase: 'idle' });
  const [dangXuat, setDangXuat] = useState(false);
  const [pick, setPick] = useState(null);
  const lichSu = useRef([]);

  const nguon = activeProject?.sources || {};
  const trackingFile = (nguon.tracking || [])[0];
  /* Mẫu SPEC nạp chung ô Form — một nút nguồn, Ti-MAT tự nhận ra kiểu. */
  const mauFile = (nguon.form || [])[0];
  const khoa = [
    activeProject?.id, trackingFile?.storedName, trackingFile?.updatedAt, trackingFile?.size,
    mauFile?.storedName, mauFile?.updatedAt, mauFile?.size,
    JSON.stringify(activeProject?.extract?.sheetView?.hidden || []),
  ].join('|');

  const specMap = activeProject?.specMap || {};
  const luu = (patch) => patchProject(activeProject.id, { specMap: { ...(activeProject.specMap || {}), ...patch } });

  useEffect(() => {
    let huy = false;
    if (!activeProject || !trackingFile || !mauFile) { setState({ phase: 'thieu' }); return undefined; }
    if (daDoc.key === khoa) { setState(daDoc.value); return undefined; }
    setState({ phase: 'dang-doc' });

    (async () => {
      const [tBuf, mBuf] = await Promise.all([
        fetchFile(activeProject.id, 'tracking', trackingFile.storedName),
        fetchFile(activeProject.id, 'form', mauFile.storedName),
      ]);
      const [tBook, mBook] = await Promise.all([
        readWorkbook(tBuf, trackingFile.storedName, {
          lazyImages: true,
          /* Sheet ẩn của Tracking không phải dữ liệu đệ trình — trước đây `sheets[0]` có thể là một sheet veryHidden. */
          skipSheet: trackingSheetFilter({ selected: activeProject.extract?.sheet, userHidden: activeProject.extract?.sheetView?.hidden }),
        }),
        readWorkbook(mBuf, mauFile.storedName, { lazyImages: true }),
      ]);
      /*
       * Form nạp vào có thể là bảng MAT hay tờ bìa RFA — hai kiểu ấy không đổ
       * SPEC được. Nói thẳng ra thay vì ném lỗi kỹ thuật của bộ đọc.
       */
      let template;
      try {
        template = readSpecTemplate(mBook.sheets);
      } catch {
        if (huy) return;
        setState({
          phase: 'khong-phai-mau',
          ten: mauFile.displayName || mauFile.storedName,
          sheets: mBook.sheets.map((s) => s.name),
        });
        return;
      }
      if (huy) { releaseWorkbook(tBook); return; }
      const san = { phase: 'san-sang', template, mauBuf: mBuf, tBook };
      if (daDoc.value?.tBook) releaseWorkbook(daDoc.value.tBook);
      daDoc.key = khoa;
      daDoc.value = san;
      setState(san);
    })().catch((error) => {
      if (!huy) setState({ phase: 'loi', message: error.message });
    });

    return () => { huy = true; };
  }, [khoa]);

  const san = state.phase === 'san-sang';
  const sheet = useMemo(() => {
    if (!san) return null;
    const ds = state.tBook.sheets;
    return ds.find((s) => s.name === specMap.sheet)
      || ds.find((s) => /^tracking$/i.test(s.name))
      || pickDataSheet(ds) || ds[0];
  }, [san, state, specMap.sheet]);

  const docNguon = useMemo(() => {
    if (!sheet) return { error: null, source: null };
    try {
      const source = readSourceFields(sheet, { headerRow: specMap.headerRow ?? null, dataFrom: specMap.dataFrom ?? null });
      source.rowsAt = (r) => sheet.rows[r];
      return { source, error: null };
    } catch (error) {
      return { source: null, error: error.message };
    }
  }, [sheet, specMap.headerRow, specMap.dataFrom]);
  const { source } = docNguon;
  const targets = useMemo(() => (san ? readTargetFields(state.template) : []), [san, state]);

  /* Chưa nối gì thì dùng gợi ý; từ lần sửa đầu tiên trở đi dây của người dùng là chuẩn. */
  const links = useMemo(() => {
    if (!source) return [];
    return specMap.links || autoLinks(source, targets);
  }, [source, targets, specMap.links]);
  const { live, orphan } = useMemo(() => (source ? resolveLinks(links, source, targets) : { live: [], orphan: [] }), [links, source, targets]);
  const map = useMemo(() => planMap(live), [live]);

  const kieuDeNghi = san ? guessKieu(state.template).kieu : null;
  const kieu = specMap.kieu || kieuDeNghi;

  const plan = useMemo(() => {
    if (!source) return null;
    try {
      return buildSpecPlan({
        sheet,
        template: state.template,
        shape: source.shape,
        map,
        kieu,
        blockHeight: Number(specMap.blockHeight) || null,
        project: projectOf(map),
      });
    } catch (error) {
      return { error: error.message };
    }
  }, [source, sheet, state, map, kieu, specMap.blockHeight]);

  const items = useMemo(() => (plan && !plan.error
    ? plan.groups.flatMap((g) => g.items.map((it) => ({ source: it.source, code: it.code, group: g.name })))
    : []), [plan]);
  const dangXem = items.some((i) => i.source === pick) ? pick : (items[0]?.source ?? null);

  const coverage = useMemo(() => {
    if (!plan || plan.error) return { dem: new Map(), giaTri: new Map(), item: null, tong: 0 };
    return { ...planCoverage(plan, dangXem), tong: plan.items };
  }, [plan, dangXem]);

  const anhTheoO = useMemo(() => new Map((sheet?.images || []).map((i) => [`${i.row}.${i.col}`, i])), [sheet]);
  const imageAt = (row, col) => anhTheoO.get(`${row}.${col}`) || null;

  /*
   * Dây mồ côi đi theo khi sửa dây khác: chúng chỉ tạm không khớp (vừa đổi dòng
   * tiêu đề, cột bị đổi tên), bỏ đi là mất luôn việc người dùng đã nối. Chỉ bỏ
   * khi ô đích của nó vừa được nối lại.
   */
  function doiDay(next, { boMoCoi = false } = {}) {
    lichSu.current = [...lichSu.current.slice(-49), links];
    const coDay = new Set(next.map((l) => l.to));
    const giu = boMoCoi ? [] : orphan.filter((o) => !coDay.has(o.to));
    luu({ links: [...next, ...giu].map(({ from, to }) => ({ from, to })) });
  }
  function hoanTac() {
    const truoc = lichSu.current[lichSu.current.length - 1];
    if (!truoc) return;
    lichSu.current = lichSu.current.slice(0, -1);
    luu({ links: truoc.map(({ from, to }) => ({ from, to })) });
  }
  function tuNoi() {
    const moi = autoLinks(source, targets, live);
    if (!moi.length) { setNotice('Các ô còn trống không tìm được cột nào khớp tên. Nối tay giúp nhé.'); return; }
    doiDay([...links, ...moi]);
    setNotice(`Đã nối thêm ${moi.length} ô theo tên cột. Dây cũ giữ nguyên.`);
  }
  function layTuDuAn(id) {
    const goc = projects.find((p) => String(p.id) === id);
    if (!goc?.specMap?.links) return;
    const { live: khop, orphan: lech } = resolveLinks(goc.specMap.links, source, targets);
    doiDay(khop);
    setNotice(`Lấy ${khop.length} dây từ "${goc.name}"${lech.length ? ` · ${lech.length} dây không áp được vì tiêu đề khác` : ''}.`);
  }

  async function xuat() {
    setDangXuat(true);
    try {
      const { buffer, report } = await writeSpecWorkbook(state.mauBuf, {
        plan,
        template: state.template,
        imageAt,
        onProgress: (done, total) => setNotice(`Đang đổ SPEC… ${done}/${total} vật liệu.`),
      });
      const dau = (k) => plan.head.find((h) => h.key === k)?.value;
      const ten = `SPEC_${[dau('id'), dau('project')].filter(Boolean).join('_') || 'hoso'}_${[dau('issued'), dau('revision')].filter(Boolean).join('_')}.xlsx`
        .replace(/[\\/?*[\]:]/g, '-');
      downloadBlob(ten, new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      setNotice(`Đã đổ ${report.sheets} nhóm · ${report.items} vật liệu · ${report.cells} ô · `
        + `${report.imagesFloat} hình nổi + ${report.imagesInCell} hình trong ô → ${ten}`);
    } catch (error) {
      setNotice(`Không đổ được SPEC: ${error.message}`);
    } finally {
      setDangXuat(false);
    }
  }

  if (!activeProject) {
    return <section className="board"><div className="empty-state"><p>Chưa chọn dự án.</p></div></section>;
  }

  /*
   * Đếm hình **và cân byte** của từng chỗ đổ, gộp ảnh trùng tên như lúc ghi —
   * để con số trên màn hình đúng bằng con số ra file, không phải ước lượng.
   */
  const demAnh = plan && !plan.error
    ? plan.groups.reduce((acc, g) => {
      g.items.forEach((item) => item.images.forEach((a) => {
        const k = `${a.slot}|${a.kind}`;
        const anh = anhTheoO.get(`${a.sourceRow}.${a.sourceCol}`);
        const cu = acc.get(k) || { so: 0, bytes: 0, ten: new Set() };
        cu.so += 1;
        if (anh && !cu.ten.has(anh.name)) { cu.ten.add(anh.name); cu.bytes += anh.bytes || 0; }
        acc.set(k, cu);
      }));
      return acc;
    }, new Map())
    : new Map();
  const tongByte = [...demAnh.values()].reduce((n, v) => n + v.bytes, 0);

  const anRa = san && plan && !plan.error
    ? imageAnchors(state.template).filter((a) => a.slot !== 'main')
    : [];
  const nhanDuoc = targets.filter((t) => t.kind !== 'auto');
  const daNoi = new Set(live.map((l) => l.to));
  const conTrong = nhanDuoc.filter((t) => !daNoi.has(t.key) && !t.hidden);
  const duAnKhac = projects.filter((p) => p.id !== activeProject.id && p.specMap?.links?.length);

  return (
    <section className="board pour-board" data-fix-context="Do SPEC" data-fix-kind="module">
      <div className="board-heading">
        <div>
          <span className="eyebrow">Đổ SPEC</span>
          <h2>Nối Excel A sang mẫu Excel B</h2>
          <p>
            Bên trái là mọi trường đọc được từ Tracking, bên phải là từng ô của mẫu. Dây nối trên bàn
            chính là thứ quyết định file SPEC.
          </p>
        </div>
      </div>

      {state.phase === 'thieu' && (
        <div className="empty-state">
          <p>
            Cần hai nguồn ở Input: <strong>Tracking</strong>{trackingFile ? ' ✓' : ' (chưa có)'} và{' '}
            <strong>Form</strong>{mauFile ? ' ✓' : ' (chưa có)'}.
          </p>
          <p><small>Nạp mẫu SPEC vào đúng ô <strong>Form</strong> — Ti-MAT tự nhận ra đó là mẫu SPEC.</small></p>
        </div>
      )}

      {state.phase === 'khong-phai-mau' && (
        <div className="pour-warn">
          <AlertTriangle size={16} />
          <span>
            <strong>{state.ten}</strong> là form kiểu khác, không có khối nhãn của mẫu SPEC
            (CHỦNG LOẠI / SỐ HIỆU / KÍCH THƯỚC…). Các sheet: {state.sheets.slice(0, 6).join(', ')}.
            Nạp mẫu SPEC vào ô Form để đổ hồ sơ SPEC; form hiện tại vẫn dùng được cho chặng Trích lọc.
          </span>
        </div>
      )}

      {state.phase === 'dang-doc' && <div className="empty-state"><p>Đang đọc Tracking và mẫu SPEC…</p></div>}

      {state.phase === 'loi' && (
        <div className="pour-warn"><AlertTriangle size={16} /> Không đọc được: {state.message}</div>
      )}

      {san && docNguon.error && (
        <div className="pour-warn">
          <AlertTriangle size={16} /> Không đọc được tiêu đề của sheet "{sheet?.name}": {docNguon.error} Chọn sheet khác hoặc chỉ dòng tiêu đề ở dưới.
        </div>
      )}

      {san && plan?.error && (
        <div className="pour-warn"><AlertTriangle size={16} /> Chưa dựng được hồ sơ: {plan.error} Nối một cột vào ô MÃ SỐ để Ti-MAT biết dòng nào là vật liệu.</div>
      )}

      {san && sheet && (
        <div className="pour-tools">
          <label>
            Sheet nguồn
            <select value={sheet.name} onChange={(event) => luu({ sheet: event.target.value, headerRow: null, dataFrom: null })}>
              {state.tBook.sheets.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
          </label>
          <label>
            Dòng tiêu đề
            <input
              type="number"
              min="1"
              value={(source?.headerRow ?? -1) + 1 || ''}
              onChange={(event) => luu({ headerRow: event.target.value ? Number(event.target.value) - 1 : null, dataFrom: null })}
            />
          </label>
          <label>
            Dữ liệu từ dòng
            <input
              type="number"
              min="1"
              value={(source?.dataFrom ?? -1) + 1 || ''}
              onChange={(event) => luu({ dataFrom: event.target.value ? Number(event.target.value) - 1 : null })}
            />
          </label>
          <span className="pour-tools-gap" />
          {duAnKhac.length > 0 && (
            <label>
              Lấy dây từ
              <select value="" onChange={(event) => event.target.value && layTuDuAn(event.target.value)}>
                <option value="">dự án khác…</option>
                {duAnKhac.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <button type="button" onClick={tuNoi} disabled={!source}><Wand2 size={14} /> Tự nối theo tên</button>
          <button type="button" onClick={hoanTac} disabled={!lichSu.current.length}><Undo2 size={14} /> Hoàn tác</button>
          <button type="button" onClick={() => doiDay([], { boMoCoi: true })} disabled={!links.length}><Eraser size={14} /> Bỏ hết dây</button>
          <button className="primary-action" type="button" disabled={dangXuat || !plan || plan.error} onClick={xuat}>
            <Download size={16} /> {dangXuat ? 'Đang đổ…' : 'Xuất hồ sơ SPEC'}
          </button>
        </div>
      )}

      {san && source && plan && !plan.error && (
        <>
          <div className="pour-stats">
            <Hang label="Nhóm" value={plan.groups.length} hint="mỗi nhóm một sheet" />
            <Hang label="Vật liệu" value={plan.items} hint="mỗi vật liệu một khối" />
            <Hang label="Ô đã nối" value={`${daNoi.size}/${nhanDuoc.length}`} hint={conTrong.length ? `còn trống: ${conTrong.slice(0, 3).map((t) => t.label).join(', ')}${conTrong.length > 3 ? '…' : ''}` : 'đủ cả'} />
            <Hang
              label="Ô sẽ ghi"
              value={plan.groups.reduce((n, g) => n + g.items.reduce((m, i) => m + i.writes.length, 0), 0)}
              hint={`${plan.head.length} ô đầu trang mỗi sheet`}
            />
          </div>

          {source.unnamedMarks > 0 && (
            <div className="pour-row warn">
              <strong><AlertTriangle size={14} /> {source.unnamedMarks} dấu X nằm dưới cột chưa có tên phòng</strong>
              <small>Những dấu này không ra được chữ nào trong VỊ TRÍ. Đặt tên phòng ở dòng {source.shape.positionRow + 1} của Tracking rồi nạp lại.</small>
            </div>
          )}

          {orphan.length > 0 && (
            <div className="pour-row warn">
              <strong><AlertTriangle size={14} /> {orphan.length} dây không còn dùng được</strong>
              <small>
                {orphan.slice(0, 5).map((o) => `${o.from.replace(/^[a-z]+:/, '')} → ${o.to.replace(/^[a-z]+:/, '')} (${o.why})`).join(' · ')}.
                Nối lại trên bàn; dây cũ không tự trỏ sang cột khác.
              </small>
            </div>
          )}

          <div className="pour-workspace">
            <SpecBoard
              key={`${activeProject.id}|${sheet.name}`}
              source={source}
              targets={targets}
              links={live}
              tenA={`Excel A · ${sheet.name}`}
              tenB={`Excel B · ${state.template.blockSheet}`}
              coverage={coverage}
              picked={dangXem}
              onLinks={doiDay}
              onNotice={setNotice}
            />
            <XemThu
              plan={plan}
              targets={targets}
              coverage={coverage}
              items={items}
              pick={dangXem}
              onPick={setPick}
              imageAt={imageAt}
            />
          </div>

          <details className="pour-groups pour-more">
            <summary><Settings2 size={14} /> Tuỳ chọn xuất · bộ {plan.kieu.toUpperCase()} · khối cao {plan.blockHeight} dòng</summary>
            <div className="pour-rows">
              {/*
                * Người dùng chốt bộ, không phải mẫu. Mẫu chỉ đề nghị qua cờ ẩn
                * dòng, vì cùng một mẫu có thể dùng cho cả hai bộ.
                */}
              <div className="pour-row">
                <strong>Bộ hồ sơ đang xuất</strong>
                <div className="pour-pick">
                  {Object.entries(KIEU).map(([key, v]) => (
                    <button
                      key={key}
                      type="button"
                      className={plan.kieu === key ? 'pour-opt on' : 'pour-opt'}
                      onClick={() => luu({ kieu: key })}
                    >
                      <span>{v.ten}</span>
                      <small>{v.bo ? `không đổ ${v.bo}` : 'đổ cả ảnh phụ'}</small>
                    </button>
                  ))}
                </div>
                <small>
                  Mẫu đề nghị <strong>{plan.kieuDeNghi.kieu.toUpperCase()}</strong> — {plan.kieuDeNghi.why}.
                  {plan.kieu !== plan.kieuDeNghi.kieu && plan.kieu === 'fur'
                    && ' Chọn FUR trên mẫu này thì Ti-MAT mở dòng ảnh phụ ra, nếu không ảnh đổ vào chỗ vô hình.'}
                </small>
              </div>

              <div className="pour-row">
                <strong><ImageIcon size={14} /> Hình sẽ đổ</strong>
                {demAnh.size ? (
                  <ul className="pour-list">
                    {[...demAnh.entries()].map(([k, v]) => {
                      const [slot, kind] = k.split('|');
                      return (
                        <li key={k}>
                          {CHO_ANH[slot] || slot}: <strong>{v.so}</strong> tấm <em>({kind})</em>
                          {' · '}<strong>{(v.bytes / 1048576).toFixed(1)} MB</strong>
                          {kind === 'trong ô' && <small> — macro Excel không đọc được loại này</small>}
                        </li>
                      );
                    })}
                  </ul>
                ) : <small>Chưa có hình nào đi qua các dây đang nối.</small>}
                <small>
                  Tổng <strong>{(tongByte / 1048576).toFixed(1)} MB</strong> ảnh vào file. Ảnh đi thẳng
                  byte gốc — không nén lại, không hạ phân giải; ảnh trùng byte chỉ lưu một lần.
                  {plan.slotsBo.length > 0 && ` Bộ ${plan.kieu.toUpperCase()} không mang ${plan.slotsBo.map((s) => (CHO_ANH[s] || s).toLowerCase()).join(', ')}.`}
                </small>
              </div>

              {anRa.some((a) => a.doc === 'nhãn') && (
                <div className="pour-row">
                  <strong><EyeOff size={14} /> Dòng bị ẩn trong khối mẫu</strong>
                  <small>
                    Mẫu VLHT ẩn ba dòng cuối khối, trong đó có chỗ hình phụ cao 300pt; mẫu FUR để hiện.
                    Ti-MAT nhân nguyên khối nên cờ ẩn đi theo — mẫu nào vào thì ra như mẫu ấy.
                  </small>
                </div>
              )}

              {plan.skipped.length > 0 && (
                <div className="pour-row warn">
                  <strong><AlertTriangle size={14} /> Bỏ qua {plan.skipped.length} dòng</strong>
                  <small>{plan.skipped.slice(0, 6).map((s) => `${s.code} (dòng ${s.row + 1}: ${s.why})`).join(' · ')}</small>
                </div>
              )}

              <label className="pour-height">
                Chiều cao khối
                <input
                  type="number"
                  min="2"
                  max="60"
                  value={specMap.blockHeight || ''}
                  placeholder={String(state.template.blockHeight)}
                  onChange={(event) => luu({ blockHeight: event.target.value || null })}
                />
                <small>
                  Mẫu chỉ có một khối nên không tự khai được khoảng cách. Macro nói {state.template.blockHeight};
                  hồ sơ cũ có bản đo ra 13. Để trống là dùng số của mẫu.
                </small>
              </label>
            </div>
          </details>

          <details className="pour-groups">
            <summary><FileSpreadsheet size={14} /> {plan.groups.length} sheet sẽ dựng</summary>
            <ol>
              {plan.groups.map((g) => (
                <li key={g.name}>
                  <strong>{g.name}</strong> — {g.items.length} vật liệu
                  <small> ({g.items.map((i) => i.code).slice(0, 8).join(', ')}{g.items.length > 8 ? '…' : ''})</small>
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
    </section>
  );
}
