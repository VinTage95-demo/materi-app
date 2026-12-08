import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSearch, Loader2 } from 'lucide-react';
import { doubleCheck } from '../doubleCheck.js';
import { isReadableWorkbook } from '../xlsx.js';

/*
 * Double check.
 *
 * The reviewer's own pass over a dossier before it goes out: they bring a MAT
 * file covering the same materials — the revision the owner approved, a
 * colleague's copy, the file that came back with comments — and Ti-MAT lays it
 * beside what was just built.
 *
 * The comparison is shown in the shape of the form itself, every row of it,
 * with the two values stacked in each cell and the differing ones marked. A
 * bare list of differences reads out of context: a changed thickness means one
 * thing next to a matching finish and another next to a changed brand. So the
 * whole sheet is on screen and the differences sit inside it.
 *
 * Ti-MAT reports; it does not adjudicate. The other file may be newer, stale,
 * or simply wrong, and only the person holding both knows which — so both
 * values are shown and the decision stays with them.
 */

const KIND_TAG = {
  'chi-co-ban-xuat': 'Chỉ có ở bản xuất',
  'chi-co-ban-doi-chieu': 'Chỉ có ở file đối chiếu',
};

export default function DoubleCheckStage({ buildExport, exportBusy }) {
  const [state, setState] = useState({ status: 'idle', message: '', result: null, referenceName: '' });
  const [selected, setSelected] = useState(null);
  const [onlyDiff, setOnlyDiff] = useState(false);

  const material = useMemo(() => {
    if (!state.result) return null;
    return state.result.materials.find((item) => item.code === selected) || state.result.materials[0] || null;
  }, [state.result, selected]);

  async function run(file) {
    if (!file) return;
    if (!isReadableWorkbook(file.name)) {
      setState({ status: 'error', message: `${file.name}: Ti-MAT chưa đọc được định dạng này.`, result: null, referenceName: '' });
      return;
    }

    setState({ status: 'busy', message: 'Đang dựng bản xuất hiện tại để đối chiếu…', result: null, referenceName: file.name });
    try {
      const mine = await buildExport();
      if (!mine) throw new Error('Chưa dựng được bản xuất. Kiểm tra Form mẫu và Tracking trước.');
      setState((current) => ({ ...current, message: `Đang đối chiếu với ${file.name}…` }));
      const theirs = await file.arrayBuffer();
      const result = await doubleCheck(mine, theirs, { referenceName: file.name });
      setState({ status: 'done', message: '', result, referenceName: file.name });
      setSelected(result.differing[0]?.code || result.materials[0]?.code || null);
      setOnlyDiff(false);
    } catch (error) {
      setState({ status: 'error', message: error.message, result: null, referenceName: file.name });
    }
  }

  const { result } = state;
  const rows = material ? (onlyDiff ? material.differingRows : material.rows) : [];

  return (
    <div className="double-check" data-fix-context="Double check - doi chieu MAT" data-fix-kind="module">
      <header className="dc-head">
        <div>
          <span className="eyebrow">Double check</span>
          <h3>Đối chiếu bản vừa xuất với một file MAT khác</h3>
          <p>
            Ti-MAT chỉ ra chỗ hai file nói khác nhau, không kết luận bên nào đúng — file kia có thể mới hơn,
            cũ hơn, hoặc sai. Khớp theo mã vật liệu nên file một vật liệu vẫn đối chiếu được với bản nhiều sheet.
          </p>
        </div>
        <label className={`primary-action${state.status === 'busy' || exportBusy ? ' is-busy' : ''}`}>
          {state.status === 'busy' ? <Loader2 size={15} className="spin" /> : <FileSearch size={15} />}
          <span>Chọn file MAT để đối chiếu</span>
          <input
            className="hidden-input"
            type="file"
            accept=".xlsx,.xlsm,.xltx,.xltm,.xlsb,.xls"
            disabled={state.status === 'busy' || exportBusy}
            onChange={(event) => { run(event.target.files?.[0]); event.target.value = ''; }}
          />
        </label>
      </header>

      {state.status === 'busy' && <p className="notice-line">{state.message}</p>}
      {state.status === 'error' && <p className="notice-line is-bad">{state.message}</p>}

      {result && (
        <>
          <div className="dc-grid">
            <Tally label="Cùng mã ở cả hai" value={result.counts.shared} />
            <Tally label="Khớp hoàn toàn" value={result.counts.same} tone={result.counts.same ? 'good' : ''} />
            <Tally label="Có khác biệt" value={result.counts.differing} tone={result.counts.differing ? 'bad' : ''} />
            <Tally label="Dòng lệch" value={result.counts.differingRows} />
            <Tally label="Ô lệch" value={result.counts.differingCells} />
            <Tally label="Chỉ có ở bản xuất" value={result.counts.onlyMine} />
            <Tally label="Chỉ có ở file đối chiếu" value={result.counts.onlyTheirs} />
          </div>

          {!result.counts.shared && (
            <p className="notice-line is-bad">
              Không có mã vật liệu nào trùng giữa hai file. Kiểm tra xem file đối chiếu có đúng dự án không.
            </p>
          )}

          {result.counts.shared > 0 && !result.counts.differing && (
            <p className="notice-line is-good"><CheckCircle2 size={14} /> Mọi mã trùng nhau đều khớp từng ô.</p>
          )}

          {material && (
            <div className="dc-compare">
              <aside className="dc-list no-fix">
                <div className="rail-title">Mã trùng ({result.materials.length})</div>
                {result.materials.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    className={`dc-list-row${item.code === material.code ? ' is-active' : ''}`}
                    onClick={() => setSelected(item.code)}
                  >
                    <span className={item.same ? 'dot on' : 'dot bad'} />
                    <span className="dc-list-code">{item.code}</span>
                    <span className="subtle">{item.same ? 'khớp' : `${item.differingRows.length} lệch`}</span>
                  </button>
                ))}
              </aside>

              <section className="dc-sheet">
                <div className="dc-sheet-head">
                  <strong>{material.code}</strong>
                  <span className="subtle">{material.sheet} ↔ {material.referenceSheet}</span>
                  <label className="dc-toggle no-fix">
                    <input type="checkbox" checked={onlyDiff} onChange={(event) => setOnlyDiff(event.target.checked)} />
                    Chỉ hiện dòng lệch
                  </label>
                </div>

                <div className="dc-scroll">
                  <table className="dc-table">
                    <thead>
                      <tr>
                        <th className="dc-col-item">ITEM / MỤC</th>
                        {material.rows[0]?.fields.map((field) => <th key={field.key}>{field.label}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.key} className={row.differing.length ? 'is-diff' : ''}>
                          <th className="dc-col-item" scope="row">
                            {row.label}
                            {KIND_TAG[row.kind] && <span className="dc-tag">{KIND_TAG[row.kind]}</span>}
                          </th>
                          {row.fields.map((field) => (
                            <td key={field.key} className={field.same ? '' : 'is-diff'}>
                              <div className="dc-pair">
                                <div className="dc-half">
                                  <span className="dc-side">Bản xuất</span>
                                  <pre>{field.mine || '—'}</pre>
                                </div>
                                <div className="dc-half">
                                  <span className="dc-side">Đối chiếu</span>
                                  <pre>{field.theirs || '—'}</pre>
                                </div>
                              </div>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {!rows.length && <p className="notice-line">Mã này khớp từng ô — bỏ chọn "chỉ hiện dòng lệch" để xem cả bảng.</p>}
              </section>
            </div>
          )}

          {(result.unreadable.mine.length > 0 || result.unreadable.theirs.length > 0) && (
            <p className="notice-line">
              Không đọc được bố cục MAT ở {result.unreadable.mine.length} sheet bản xuất
              và {result.unreadable.theirs.length} sheet file đối chiếu — không tính vào kết quả trên.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Tally({ label, value, tone = '' }) {
  return (
    <div className={`dc-tally${tone ? ` is-${tone}` : ''}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
