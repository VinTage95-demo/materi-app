import { fromJson, graphValues } from './graph.js';
import { refreshGraph } from './store.js';
import { explodeWorkbook, trackingTable, formTableFromLayout, fileKey } from './tree.js';
import { rebindTrackingSources, rebindEdges } from './linkAudit.js';
import { formRows, graphOwns } from '../matForm.js';

/*
 * Bàn mapping → giá trị cho bộ xuất MAT (1.2.2).
 *
 * Một hàm dùng chung cho màn hình Form, bộ xuất và bài kiểm, để ba nơi nói
 * cùng một chuyện:
 *
 *  - có đồ thị đã lưu → đồ thị ấy, làm mới theo form hiện tại + đơn mapping;
 *  - chưa có (dự án chỉ lưu đơn mapping) → dựng **đúng thứ bàn mapping đang
 *    vẽ**: mặc định cộng đơn. Trước đây nhánh này trả về rỗng, nên dây đã cắt
 *    trên bàn mapping không tác dụng gì với file xuất (user 19/09, ô E17–F17);
 *  - ô đã **cắt hết dây** → để trống (xuất N/A), không lặng lẽ quay về logic
 *    dựng sẵn — cắt dây là ý định "ô này không nhận gì".
 *
 * Trả về `{ values, cut }`: `values[mã][dòng] = { requirement, answer, … }`,
 * `cut` là danh sách ô đã cắt (để nói ra trên màn hình / thông báo).
 */
const SIDE_KEY = { contractRef: 'contractRef', contract: 'requirement', proposal: 'answer', evaluation: 'evaluation' };

export function exportGraphValues({
  canvas = null, rules = null, mapping = null, trackingName = 'Tracking', workbook = null, sheet = null,
  formMeta = null, formLayout = null, records = [],
}) {
  if (!sheet || !mapping || !records.length) return { values: {}, cut: [], report: null };
  const sheetsById = new Map([[`${fileKey('tracking', trackingName)}::${sheet.name}`, sheet]]);
  const freshForm = formLayout ? formTableFromLayout(formMeta, formLayout, { x: 480, y: 0 }) : null;

  let graph = null;
  let rebound = 0;
  if (canvas?.nodes?.length) {
    const parsed = fromJson(canvas);
    /*
     * Trỏ bảng nguồn về đúng file/sheet của dự án **trước khi tính**.
     *
     * Đo trên 8443: node nguồn còn mang id `tbl::tracking:master-tracking-v2.1
     * .xlsx::Material Spec` sau khi áp đơn "Chichi", trong khi dự án đọc
     * `261008_…_R0.xlsx` / "Material Spec (2)". `graphValues` tra `sheetsById`
     * không thấy nên trả **0** giá trị — cả hồ sơ chạy bằng logic dựng sẵn.
     * Không ghi đè bàn đã lưu: chỉ sửa bản đem đi tính.
     */
    const bound = rebindTrackingSources(parsed.nodes, { trackingName, sheetName: sheet.name });
    rebound = bound.changed;
    const nodes = bound.changed ? bound.nodes : parsed.nodes;
    const edges = bound.changed ? rebindEdges(parsed.edges, bound.moved) : parsed.edges;
    graph = refreshGraph(nodes, edges, freshForm, rules);
  } else {
    if (!workbook || !freshForm) return { values: {}, cut: [] };
    const meta = { id: fileKey('tracking', trackingName), name: trackingName, folderId: 'tracking', kind: 'workbook', sheetNames: workbook.sheets.map((s) => s.name) };
    const branch = (explodeWorkbook('tracking', meta, workbook).children || []).find((sb) => sb.sheetName === sheet.name);
    if (!branch) return { values: {}, cut: [] };
    const source = trackingTable(branch, sheet.rows, mapping || {}, { x: 0, y: 0 });
    graph = refreshGraph([source, freshForm], [], null, rules);
  }

  const values = graphValues(graph.nodes, graph.edges, sheetsById, records);

  const cut = cutCells(graph.nodes, graph.edges, rules);
  withCut(values, cut, records);
  return { values, cut, graph, rebound, report: graph.report ? { ...graph.report, rebound } : null };
}

/**
 * Ô đã **cắt hết dây** trên bàn mapping: `[{row, side}]`.
 *
 * Dùng chung cho bộ xuất và bàn mapping (1.3.46), để bàn biết ô nào file sẽ
 * ghi N/A thay vì tưởng logic dựng sẵn còn điền.
 */
export function cutCells(nodes, edges, rules) {
  const target = nodes.find((n) => n.type === 'table' && n.data?.kind === 'output');
  const roleOf = new Map((target?.data?.fields || []).map((f) => [f.key, `${f.formRow}.${f.side}`]));
  const fed = new Set(edges.filter((e) => e.target === target?.id).map((e) => roleOf.get(e.targetHandle)).filter(Boolean));
  return [...new Set((rules?.removed || []).map((key) => String(key).split('>')[1]?.replace(/#\d+$/, '')).filter(Boolean))]
    .filter((role) => !fed.has(role))
    .map((role) => { const [row, side] = role.split('.'); return { row, side }; })
    .filter(({ row, side }) => SIDE_KEY[side] && (side === 'evaluation' || graphOwns(formRows.find((r) => r.key === row) || {})));
}

/** Ghi "ô đã cắt" vào bảng giá trị: đề bài/đệ trình để trống (xuất N/A), đánh giá ghi N/A. Sửa tại chỗ. */
export function withCut(values, cut, records) {
  if (!cut.length) return values;
  records.forEach((record) => {
    cut.forEach(({ row, side }) => {
      const forRecord = (values[record.key] ||= {});
      const cell = (forRecord[row] ||= {});
      if (cell[SIDE_KEY[side]] === undefined) cell[SIDE_KEY[side]] = side === 'evaluation' ? 'N/A' : '';
    });
  });
  return values;
}
