import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileDown,
  Columns3,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  GripVertical,
  Images,
  LayoutDashboard,
  Palette,
  Pencil,
  Plus,
  ArrowUpCircle,
  Save,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import './styles.css';
import { loadStore, saveStore, mergeById, uploadFile, fetchFile, deleteUploads } from './store.js';
import { readWorkbook, trackingSheetFilter, releaseWorkbook, isReadableWorkbook, isRichWorkbook, workbookFormatNote, headerColours, bannersAbove, guessHeaderRow, sheetColumns, dataRows, imagesByCell, pickDataSheet, withEdits } from './xlsx.js';
import { ZONES, guessZones, guessZoneMapping, healZones, buildRecords, materialForFileName, reviewGrouping } from './tracking.js';
import TrackingStage, { ExtractLoading } from './stages/Tracking.jsx';
import MappingCanvas from './stages/MappingCanvas.jsx';
import CustomFields from './stages/CustomFields.jsx';
import SpecSource, { SpecCompareSwitch } from './stages/SpecSource.jsx';
import SyncPmtk from './stages/SyncPmtk.jsx';
import TrackingUpdate from './stages/TrackingUpdate.jsx';
import UpdatePanel, { useUpdateStatus } from './stages/UpdatePanel.jsx';
import { releaseCrops, specFileKind, trackingSpecSpan } from './specScan.js';
import { graphValues as graphValuesFor, fromJson } from './canvas/graph.js';
import { planTrackingUpdate, resolveTrackingUpdate, refreshCanvasTracking, remapProjectKeys } from './trackingUpdate.js';
import { refreshGraph } from './canvas/store.js';
import { readFormLayout, formTableFromLayout } from './canvas/tree.js';
import { exportGraphValues } from './canvas/exportValues.js';
import { rebindTrackingSources, rebindEdges } from './canvas/linkAudit.js';
import SlotMapping, { SlotSheets } from './stages/SlotMapping.jsx';
import { slotLayoutFor, isMatTableForm, compactSlotLayout, recipeFor, USER, formFileVerdict, slotIssues, sourceTokens } from './slotForm.js';
import { emptyLearning, learningScorer, teachLine, recordPick, picksFromRecipes, picksFromCanvas, kindLabel } from './learning.js';
import { setDetailLearning } from './fieldParse.js';
import { buildSlotWorkbook } from './slotExport.js';
import { isPptxName, readPptxSlotLayout, buildSlotPptx } from './slotPptx.js';
import { scanSpecSources, specRowsByCode } from './specScan.js';
import { codeColumnProblem, guessStatusColumn, recordStatus } from './tracking.js';
import ExportStatus from './stages/ExportStatus.jsx';
import { fileKey } from './canvas/tree.js';
import FormStage from './stages/FormStage.jsx';
import RowEvaluations from './stages/RowEvaluations.jsx';
import { evaluateAll, mergeTemplates } from './matEvaluation.js';
import { formRows as MAT_ROWS } from './matForm.js';
import DoubleCheckStage from './stages/DoubleCheck.jsx';
import CrossRef from './stages/CrossRef.jsx';
import { buildMatWorkbook } from './matExport.js';
import { pushStep, restorePatch, stepTime } from './history.js';
import SharedKnowledge from './stages/SharedKnowledge.jsx';
import { loadKnowledge, forgetKnowledge, knowledgeRevision } from './knowledgeAdvice.js';
import History from './stages/History.jsx';
import Crash from './stages/Crash.jsx';
import SpecPour from './stages/SpecPour.jsx';

/*
 * Ti-MAT shell.
 *
 * Three stages: Dashboard (overall workload), Input (create a project and load
 * Tracking + Form, with Spec as an optional priority source), and Trích lọc &
 * Mapping (read the Tracking workbook and map its columns onto the MAT base
 * fields). The third stage unlocks once Tracking and Form are present.
 *
 * Comment and cloud annotation are merged into one feature called FIX: draw a
 * region, write the comment, save. Each note captures the `data-fix-context` of
 * the element under the region so an agent acts on the exact object circled.
 */

const modules = [
  ['dashboard', 'Dashboard', LayoutDashboard],
  ['input', 'Input', Upload],
  ['extract', 'Trích lọc', Table2],
  ['spec', 'Đổ SPEC', FileSpreadsheet],
];

const routeKeys = new Set(modules.map(([key]) => key));

export const COMPARISON_MODES = [
  { key: 'contract-proposal', label: 'Đề bài ↔ Đệ trình', left: 'contract', right: 'proposal', stable: true },
  { key: 'proposal-agreement', label: 'Hợp đồng ↔ Đệ trình', left: 'agreement', right: 'proposal' },
  { key: 'contract-agreement', label: 'Đề bài ↔ Hợp đồng', left: 'contract', right: 'agreement' },
  { key: 'all-three', label: 'Cả 3 nhóm', left: 'contract', right: 'proposal', threeWay: true },
];

function comparisonModeOf(key) {
  return COMPARISON_MODES.find((item) => item.key === key) || COMPARISON_MODES[0];
}

function remapComparisonRecord(record, modeKey) {
  const mode = comparisonModeOf(modeKey);
  if (mode.key === 'contract-proposal' || mode.threeWay) return record;
  const side = (key) => record[key] || {};
  return {
    ...record,
    comparisonMode: mode.key,
    comparisonLabel: mode.label,
    contract: { ...side(mode.left) },
    proposal: { ...side(mode.right) },
    comparisonSource: {
      left: mode.left,
      right: mode.right,
      originalContract: record.contract,
      agreement: record.agreement,
      originalProposal: record.proposal,
    },
  };
}

function remapComparisonRecords(records, modeKey) {
  return records.map((record) => remapComparisonRecord(record, modeKey));
}

const sourceKinds = [
  {
    key: 'tracking',
    label: 'Tracking',
    hint: 'Danh mục vật liệu theo hợp đồng (Excel, CSV/TSV hoặc PDF).',
    accept: '.xlsx,.xlsm,.xltx,.xltm,.xlsb,.xls,.csv,.tsv,.pdf',
    multiple: false,
    directory: false,
    icon: FileSpreadsheet,
  },
  {
    key: 'spec',
    label: 'Spec gốc',
    optional: true,
    /*
     * Mô tả phải nói đúng việc đang làm.
     *
     * Thẻ này còn ghi "đặt tên theo mã vật liệu để tự khớp" — đúng với thời OCR
     * crop tay, sai với việc hiện tại: Ti-MAT **tự tìm mã bên trong file** và
     * cắt nguyên dòng của mã ấy. Tên file chỉ còn là đường lui cho ảnh rời, vốn
     * không có lớp chữ để dò.
     */
    hint: 'Không bắt buộc. Có file spec riêng thì ưu tiên; nếu không, Ti-MAT crop từ ảnh/dòng trong Tracking.',
    accept: 'image/*,.pdf,.doc,.docx,.xlsx,.xlsm,.xlsb,.xls',
    multiple: true,
    directory: true,
    alsoFiles: true,
    icon: Images,
  },
  {
    key: 'form',
    label: 'Form',
    /*
     * Form phải là Excel (quyết định 12/09): form master là những ô có vị trí,
     * PDF không có ô nào để đổ vào. Form bảng MAT dùng như cũ; form kiểu RFA
     * thì ô tô vàng là ô nhận giá trị.
     */
    /*
     * **Một nút nguồn cho mọi kiểu form** (user 20/10).
     *
     * Có lúc Ti-MAT có thêm ô "Mẫu SPEC" riêng. Tách ra là sai: người dùng phải
     * đoán file của mình thuộc ô nào, và ô Form để trống thì dự án mãi 1/2,
     * chặng Trích lọc khoá, luật "không đủ trường thì không mapping" không bao
     * giờ chạy. Nay một nút, Ti-MAT tự nhận ra mình đang cầm kiểu gì:
     * bảng MAT, tờ bìa RFA, hay mẫu SPEC.
     */
    hint: 'Form master của dự án (Excel .xlsx, hoặc PowerPoint .pptx cho RFA). Bảng MAT dùng như cũ; form RFA Excel thì tô vàng ô nhận giá trị; form RFA PowerPoint thì nội dung cứng ở slide master, nội dung động là các shape chữ trên slide; mẫu SPEC nạp thẳng vào đây để đổ ra hồ sơ SPEC.',
    accept: '.xlsx,.xlsm,.xltx,.xltm,.pptx',
    multiple: false,
    directory: false,
    icon: FileText,
  },
];

/*
 * The spec folder is one folder, used for everything a spec photo answers:
 * the text read off a crop, the sheet that goes into the dossier, and the
 * approved-sample pane of the comparison block. It was briefly two sources and
 * users loaded the same folder into both, which is the sign that it was one
 * thing all along.
 */
const requiredKinds = sourceKinds.filter((kind) => !kind.optional);

/* Một nút Form, ba kiểu file. Ti-MAT nói ra nó nhận được kiểu nào. */
const KIEU_FORM = {
  mat: 'nhận ra bảng MAT',
  slot: 'nhận ra form RFA (ô tô vàng)',
  pptx: 'nhận ra form RFA PowerPoint — mỗi shape chữ trên slide là một ô nhận giá trị',
  spec: 'nhận ra mẫu SPEC — bàn mapping nối thẳng vào khối, và đổ hồ sơ ở chặng Đổ SPEC',
};

const WORKSPACE_KEY = 'timat-workspace';
const DEFAULT_PREFS = { theme: 'dark', scale: 1, tint: '#ff7a1a' };
const tintOptions = ['#ff7a1a', '#0a84ff', '#30d158', '#bf5af2', '#ff2d55'];

function loadWorkspaceState() {
  try {
    const saved = JSON.parse(localStorage.getItem(WORKSPACE_KEY) || '{}');
    return { ...saved, prefs: { ...DEFAULT_PREFS, ...(saved.prefs || {}) } };
  } catch {
    return { prefs: DEFAULT_PREFS };
  }
}

function cleanPrefs(next) {
  const scale = Number(next.scale);
  const tint = /^#[0-9a-f]{6}$/i.test(next.tint || '') ? next.tint : DEFAULT_PREFS.tint;
  return {
    theme: next.theme === 'light' ? 'light' : 'dark',
    scale: Math.min(1.2, Math.max(0.85, Number.isFinite(scale) ? scale : DEFAULT_PREFS.scale)),
    tint,
  };
}

function initialModule(saved) {
  const hash = window.location.hash.replace('#', '').trim();
  if (routeKeys.has(hash)) return hash;
  return routeKeys.has(saved.activeModule) ? saved.activeModule : 'dashboard';
}

function emptySources() {
  return Object.fromEntries(sourceKinds.map((kind) => [kind.key, []]));
}

function describeFile(file) {
  return {
    name: file.name,
    size: file.size,
    type: file.type || '',
    path: file.webkitRelativePath || '',
    addedAt: new Date().toISOString(),
  };
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function fileStem(name = '') {
  return name.split(/[\\/]/).pop().replace(/\.[^.]+$/, '').trim();
}

function isImageFile(file) {
  return /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.storedName || file.name || '');
}

/*
 * Re-selecting a folder must not pile duplicates onto the list: an entry with
 * the same name is replaced by the freshly uploaded one, which also clears the
 * metadata-only leftovers from before uploads existed.
 */
/*
 * Re-importing a source: the newest import of a file is the one that counts.
 *
 * A file that comes in again replaces the entry it had before — same name,
 * newer bytes, newer timestamp — rather than sitting beside it as a duplicate.
 *
 * What does *not* get replaced is the name the user typed. The display name is
 * how a spec photo finds its material, so re-importing the same folder must
 * not quietly reset a correction they made; only an explicit rename changes it.
 */
/*
 * When a project last took in data.
 *
 * Every source carries the moment it was imported, so the newest of those is
 * the project's own "as of". Shown on the card because two projects for the
 * same job read identically otherwise, and one of them has a delete button.
 */
function projectStamp(project) {
  const stamps = Object.values(project.sources || {})
    .flat()
    .map((file) => file?.updatedAt || file?.addedAt)
    .filter(Boolean)
    .sort();
  const latest = stamps[stamps.length - 1] || project.createdAt;
  if (!latest) return 'chưa có mốc thời gian';
  const when = new Date(latest);
  const date = when.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = when.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return `nạp gần nhất ${date} ${time}`;
}

function mergeFiles(existing, incoming) {
  const byName = new Map(existing.map((file) => [file.name, file]));
  incoming.forEach((file) => {
    const previous = byName.get(file.name);
    byName.set(file.name, {
      ...file,
      displayName: previous?.displayName ?? file.displayName,
      addedAt: previous?.addedAt ?? file.addedAt,
      updatedAt: file.addedAt,
      replaced: !!previous,
    });
  });
  return [...byName.values()];
}

/* Entries recorded before uploads existed hold no bytes and cannot be read. */
function unusableFiles(files) {
  return files.filter((file) => !file.storedName);
}

/* Một object rỗng dùng chung, để "chưa có gì" không đổi định danh mỗi render. */
const EMPTY_EDITS = {};
const EMPTY_GRAPH_VALUES = {};
const EMPTY_MAP = {};
const EMPTY_LIST = [];

/*
 * Hai bản mapping có cùng nội dung không — so theo từng khối, từng trường.
 *
 * Dùng để **không ghi lại cái y hệt**: một lần ghi là một object mới, mà mọi
 * thứ phía sau (bản ghi vật liệu, bàn mapping, đánh giá) đều lấy `mapping` làm
 * mốc nhận diện, nên ghi thừa là tính lại thừa.
 */
function sameMapping(a, b) {
  const zones = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const zone of zones) {
    const left = (a || {})[zone] || {};
    const right = (b || {})[zone] || {};
    const fields = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const field of fields) if (left[field] !== right[field]) return false;
  }
  return true;
}

/*
 * Giữ lại kết quả nặng khi tạm thời chưa cần tới nó.
 *
 * `useMemo` quên ngay khi điều kiện “đang cần” tắt đi: rời tab Form là bàn
 * mapping bị vứt, quay lại phải tính lại từ đầu — đo trên dự án 010 là 1,2 s
 * mỗi lần qua lại. Ở đây kết quả chỉ tính lại khi **nguồn vào đổi thật**; chưa
 * cần thì trả lại bản cũ, không tính gì cả.
 */
function useHeavyValue(needed, inputs, compute, fallback) {
  const cache = useRef({ inputs: null, value: fallback });
  const same = cache.current.inputs
    && cache.current.inputs.length === inputs.length
    && cache.current.inputs.every((item, index) => item === inputs[index]);
  if (!same && needed) cache.current = { inputs, value: compute() };
  return cache.current.value;
}

/** Hand a generated file to the browser's downloader. */
function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function projectReadiness(project) {
  // Optional sources do not gate anything, so they stay out of the count.
  const filled = requiredKinds.filter((kind) => (project.sources[kind.key] || []).length > 0).length;
  return { filled, total: requiredKinds.length, pct: Math.round((filled / requiredKinds.length) * 100) };
}

/* Mapped fields across every Tracking zone. */
/*
 * Bao nhiêu mối nối đang có.
 *
 * Từ khi tab Mapping là bàn mapping, con số thật nằm ở đồ thị: bao nhiêu đường
 * nối từ một cột nguồn về một ô của form. Đếm số cột đã gán vùng như trước chỉ
 * nói được một nửa việc, và nói lệch — nó không biết cột ấy có về tới đâu không.
 * Dự án chưa dựng đồ thị thì mới dùng lại cách đếm cũ.
 */
function countMapped(project) {
  const edges = project?.extract?.canvas?.edges;
  if (edges?.length) return edges.length;
  const mapping = project?.extract?.mapping;
  if (!mapping) return 0;
  return ZONES.reduce((sum, zone) => sum + Object.keys(mapping[zone.key] || {}).length, 0);
}

function isProjectReady(project) {
  return !!project && projectReadiness(project).filled === requiredKinds.length;
}

function App() {
  const saved = useMemo(loadWorkspaceState, []);
  const [activeModule, setActiveModule] = useState(() => initialModule(saved));
  const [projects, setProjects] = useState(saved.projects || []);
  const [activeProjectId, setActiveProjectId] = useState(saved.activeProjectId || null);
  const [prefs, setPrefs] = useState(() => cleanPrefs(saved.prefs || DEFAULT_PREFS));
  const [prefsOpen, setPrefsOpen] = useState(false);
  /* Cập nhật app: chỉ có trong bản desktop, bản web tự ẩn. */
  const { status: updateStatus, available: updateAvailable, refresh: refreshUpdate } = useUpdateStatus();
  const [updateOpen, setUpdateOpen] = useState(false);
  const [notice, setNotice] = useState('Tạo dự án ở Input, rồi nạp Tracking và Form. Spec gốc là nguồn bổ sung, có thì ưu tiên.');
  const [store, setStore] = useState({ status: 'loading', reason: '', files: {}, updatedAt: null });
  const storeReady = useRef(false);
  const lastSaved = useRef('');
  const stageRef = useRef(null);

  const activeProject = useMemo(
    () => projects.find((project) => project.id === activeProjectId) || null,
    [projects, activeProjectId],
  );
  const canExtract = isProjectReady(activeProject);

  useEffect(() => {
    let cancelled = false;
    loadStore('projects').then((projectStore) => {
      if (cancelled) return;
      if (!projectStore.available) {
        setStore({ status: 'local', reason: projectStore.reason, files: {}, updatedAt: null });
        storeReady.current = true;
        return;
      }
      setProjects((current) => mergeById(projectStore.data.projects, current));
      setStore({
        status: 'file',
        reason: '',
        files: { projects: projectStore.file },
        updatedAt: projectStore.updatedAt,
      });
      storeReady.current = true;
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!storeReady.current || store.status === 'local') return undefined;
    // Boot merges rebuild the arrays even when nothing changed; don't rewrite the files for that.
    const snapshot = JSON.stringify({ projects });
    if (snapshot === lastSaved.current) return undefined;
    const timer = setTimeout(() => {
      lastSaved.current = snapshot;
      saveStore('projects', { projects }).then((a) => {
        setStore((current) => (a.available
          ? { ...current, status: 'file', updatedAt: a.updatedAt, reason: '' }
          : { ...current, status: 'local', reason: a.reason }));
      });
    }, 200);   // 1.3.1: 500 → 200 ms — đóng app ngay sau khi sửa vẫn kịp ghi xuống đĩa
    return () => clearTimeout(timer);
  }, [projects, store.status]);

  useEffect(() => {
    if (window.location.hash !== `#${activeModule}`) {
      window.history.replaceState(null, '', `#${activeModule}`);
    }
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ activeModule, projects, activeProjectId, prefs }));
  }, [activeModule, projects, activeProjectId, prefs]);

  function patchProject(id, patch) {
    setProjects((current) => current.map((project) => (project.id === id ? { ...project, ...patch } : project)));
  }

  /*
   * Ghi một phần cấu hình trích lọc, **gộp vào bản mới nhất** chứ không vào bản
   * của lần render này. Bàn mapping ghi hai lần liền nhau (đồ thị rồi đơn
   * mapping); gộp theo bản cũ thì lần sau đè mất lần trước — đo trên dự án 000:
   * `extract.canvas` không bao giờ được lưu, nên bộ xuất bỏ qua mọi dây đã cắt.
   */
  function patchExtract(id, patch) {
    setProjects((current) => current.map((project) => {
      if (project.id !== id) return project;
      const before = project.extract || {};
      const after = { ...before, ...patch, updatedAt: new Date().toISOString() };
      /*
       * Mỗi lần ghi cấu hình là một bước trong lịch sử (1.3.25). `pushStep` tự
       * biết lúc nào không có gì đổi, tự gộp mấy lần sửa cùng một việc liền
       * nhau, và tự chặn trần — nên gọi đúng ở đây là đủ cho mọi lối sửa.
       */
      return { ...project, extract: after, history: pushStep(project.history, before, after) };
    }));
  }

  /*
   * Quay về một bước: vá đúng những khoá người dùng sửa được, rồi ghi tiếp một
   * bước mới. Không có đường nào mất, nên không cần hỏi lại.
   */
  function restoreStep(step) {
    if (!activeProject || !step?.snapshot) return;
    const patch = restorePatch(step);
    setProjects((current) => current.map((project) => {
      if (project.id !== activeProject.id) return project;
      const before = project.extract || {};
      const after = { ...before, ...patch, updatedAt: new Date().toISOString() };
      return {
        ...project,
        extract: after,
        history: pushStep(project.history, before, after, {
          level: 'ok',
          mark: true,
          kind: 'moc',
          title: `Quay về: ${step.title}`,
          detail: `bước lúc ${stepTime(step)}${step.detail ? ` — ${step.detail}` : ''}`,
        }),
      };
    }));
    setNotice(`Đã quay về bước “${step.title}”. Quay nhầm thì bấm tiếp bước mới nhất trong Lịch sử để trở lại.`);
  }

  function createProject(name) {
    const clean = name.trim();
    if (!clean) return;
    const project = {
      id: Date.now(),
      name: clean,
      createdAt: new Date().toISOString(),
      sources: emptySources(),
      extract: null,
    };
    setProjects((current) => [project, ...current]);
    setActiveProjectId(project.id);
    setNotice(`Đã tạo dự án ${clean}. Nạp Tracking, Spec và Form cho dự án này.`);
  }

  function deleteProject(id) {
    const project = projects.find((item) => item.id === id);
    setProjects((current) => current.filter((item) => item.id !== id));
    setActiveProjectId((current) => (current === id ? null : current));
    deleteUploads(id);
    setNotice(`Đã xoá dự án ${project?.name || id}.`);
  }

  function reorderProject(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    setProjects((current) => {
      const fromIndex = current.findIndex((item) => item.id === fromId);
      const toIndex = current.findIndex((item) => item.id === toId);
      if (fromIndex < 0 || toIndex < 0) return current;
      const next = [...current];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
    setNotice('Đã đổi thứ tự dự án trên Dashboard.');
  }

  /** Đọc thử một file trước khi nhận nó làm form mẫu. */
  async function checkFormFile(file, project) {
    let book = null;
    /* Form RFA PowerPoint: đọc shape trên slide, không đọc như workbook. */
    if (isPptxName(file.name)) {
      try {
        const layout = await readPptxSlotLayout(await file.arrayBuffer());
        return { ok: true, kind: 'pptx', slots: layout.slots.length };
      } catch (error) {
        return { ok: false, message: `Không đọc được ${file.name} làm form RFA PowerPoint: ${error.message} Form đang dùng giữ nguyên.` };
      }
    }
    try {
      book = await readWorkbook(await file.arrayBuffer(), file.name, { lazyImages: true });
      return formFileVerdict(book, file.name, savedSlotLayout(project));
    } catch (error) {
      return { ok: false, message: `Không đọc được ${file.name}: ${error.message}. Form đang dùng giữ nguyên.` };
    } finally {
      if (book) releaseWorkbook(book);
    }
  }

  /** File names a source already holds, read before an import rewrites it. */
  function activeSourceNames(projectId, kindKey) {
    return (projects.find((item) => item.id === projectId)?.sources[kindKey] || []).map((file) => file.name);
  }

  async function addSourceFiles(projectId, kindKey, fileList, { replace = false } = {}) {
    let kieuForm = '';
    const picked = [...fileList];
    if (!picked.length) return;
    const kind = sourceKinds.find((item) => item.key === kindKey);
    const chosen = kind.multiple ? picked : picked.slice(0, 1);

    /*
     * Tracking mới cho một dự án đã có cấu hình: **đồng bộ, không xoá**.
     *
     * Trước đây nhánh này rơi thẳng xuống `extract = null` bên dưới — mất vùng,
     * mapping, đơn mapping và mọi ô sửa tay chỉ vì nạp REV mới của chính file
     * ấy. Giờ nó đọc hai bản, so tiêu đề, và bày ra bảng xem trước; chỉ khi bấm
     * Áp mới upload. "Nạp như Tracking khác" (`replace`) giữ lối cũ.
     */
    if (kindKey === 'tracking' && !replace) {
      const project = projects.find((item) => item.id === projectId);
      const current = project?.sources?.tracking?.[0];
      if (current?.storedName && project?.extract?.mapping
        && isReadableWorkbook(current.storedName) && isReadableWorkbook(chosen[0].name)) {
        await startTrackingUpdate(project, current, chosen[0]);
        return;
      }
    }

    /*
     * Ô Form chỉ nhận **form mẫu** (user 19/09: nạp nhầm file Tracking 91 MB vào
     * ô Form làm hỏng cả xuất lẫn bàn mapping mà không có gì báo). Đọc thử trước
     * khi lưu: không có bảng REQUIREMENTS / CONTRACTOR PROPOSAL và cũng không có
     * ô nhận giá trị thì từ chối, nói rõ file trông như gì, giữ form đang dùng.
     */
    if (kindKey === 'form') {
      setNotice(`Đang kiểm ${chosen[0].name} có phải form mẫu không...`);
      const check = await checkFormFile(chosen[0], projects.find((item) => item.id === projectId));
      if (!check.ok) {
        setNotice(check.message);
        return;
      }
      /* Nói ra Ti-MAT nhận file này là kiểu form nào — một nút, ba kiểu. */
      kieuForm = check.kind || '';
    }

    setNotice(`Đang nạp ${chosen.length} file vào ${kind.label}...`);

    // Upload before recording, so the app never claims a file it does not hold.
    const stored = [];
    const failed = [];
    for (const file of chosen) {
      const meta = describeFile(file);
      if (store.status !== 'file') {
        failed.push(meta.name);
        continue;
      }
      const result = await uploadFile(projectId, kindKey, file);
      if (result.ok) {
        stored.push({
          ...meta,
          storedName: result.storedName,
          displayName: kindKey === 'spec' && isImageFile(meta) ? fileStem(meta.name) : undefined,
        });
      }
      else failed.push(meta.name);
    }

    // Read before the state update, so "already there" means before this import.
    const before = new Set(activeSourceNames(projectId, kindKey));

    if (stored.length) {
      setProjects((current) => current.map((project) => {
        if (project.id !== projectId) return project;
        const existing = project.sources[kindKey] || [];
        const next = kind.multiple ? mergeFiles(existing, stored) : stored.slice(0, 1);
        // A new Tracking file invalidates any extraction built from the old one.
        const extract = kindKey === 'tracking' ? null : project.extract;
        /* Form cũ được nhớ lại (3 bản), để thay nhầm thì một nút là dùng lại được. */
        const formHistory = kindKey === 'form' && existing[0]?.storedName
          ? [existing[0], ...(project.formHistory || [])]
            .filter((file, at, list) => file.storedName !== next[0]?.storedName && list.findIndex((f2) => f2.storedName === file.storedName) === at)
            .slice(0, 3)
          : project.formHistory;
        return {
          ...project,
          sources: { ...project.sources, [kindKey]: next },
          extract,
          ...(formHistory ? { formHistory } : {}),
          history: pushStep(project.history, project.extract, extract, {
            level: 'ok',
            mark: true,
            title: `${kind.label}: ${stored.length} file đã nạp`,
            detail: stored.map((file) => file.name).join(', '),
          }),
        };
      }));

      /*
       * Say plainly what an import did. Re-importing is how the user updates a
       * source, so "3 file cập nhật đè bản cũ" is the useful half of the news —
       * a count of files alone reads as though nothing was overwritten.
       */
      const replaced = kind.multiple
        ? stored.filter((file) => before.has(file.name)).length
        : Number(before.size > 0);
      const added = stored.length - (kind.multiple ? replaced : Number(before.size > 0));
      const parts = [];
      if (added > 0) parts.push(`${added} file mới`);
      if (replaced > 0) parts.push(`${replaced} file cập nhật đè bản cũ`);
      if (kindKey === 'spec' && replaced > 0) parts.push('tên hiển thị đã sửa được giữ nguyên');
      if (kindKey === 'tracking' && before.size) parts.push('bỏ cấu hình cũ, trích lọc dựng lại theo file mới');
      if (kieuForm) parts.push(KIEU_FORM[kieuForm] || kieuForm);
      if (failed.length) parts.push(`${failed.length} file lỗi`);
      setNotice(`${kind.label}: ${parts.join(', ')}.`);
    } else {
      setNotice(`Không lưu được file vào ${kind.label}${store.status !== 'file' ? ' vì chưa nối được server dự án' : ''}: ${failed.slice(0, 3).join(', ')}.`);
    }
  }

  /* Bản Tracking mới đang chờ duyệt: đã đọc và so, **chưa upload, chưa đổi gì**. */
  const [trackingUpdate, setTrackingUpdate] = useState(null);

  function closeTrackingUpdate() {
    trackingUpdate?.books?.forEach((book) => releaseWorkbook(book));
    setTrackingUpdate(null);
  }

  async function startTrackingUpdate(project, current, file) {
    closeTrackingUpdate();
    const base = { projectId: project.id, file, oldName: current.name };
    setTrackingUpdate({ ...base, status: 'loading' });
    const books = [];
    try {
      /* Bản cũ đọc từ server trước khi bất cứ thứ gì được ghi; bản mới đọc ngay trong bộ nhớ. */
      /* Cả hai bản bỏ cùng những sheet ẩn như màn Tracking (`trackingSheetFilter`). */
      const skipSheet = trackingSheetFilter({ selected: project.extract?.sheet, userHidden: project.extract?.sheetView?.hidden });
      books.push(await readWorkbook(await fetchFile(project.id, 'tracking', current.storedName), current.storedName, { lazyImages: true, skipSheet }));
      books.push(await readWorkbook(await file.arrayBuffer(), file.name, { lazyImages: true, skipSheet }));
      const plan = planTrackingUpdate({ oldWorkbook: books[0], newWorkbook: books[1], newName: file.name, extract: project.extract });
      setTrackingUpdate({ ...base, status: 'ready', plan, books });
    } catch (error) {
      books.forEach((book) => releaseWorkbook(book));
      setTrackingUpdate({ ...base, status: 'error', error: error.message || String(error) });
    }
  }

  async function applyTrackingUpdate(choices) {
    const pending = trackingUpdate;
    if (!pending?.plan) return;
    const result = resolveTrackingUpdate(pending.plan, choices);
    if (result.pending.renames.length || result.pending.guesses.length) return;

    const upload = await uploadFile(pending.projectId, 'tracking', pending.file);
    if (!upload.ok) {
      setNotice(`Không lưu được ${pending.file.name} lên server — Tracking giữ nguyên bản cũ.`);
      return;
    }
    const meta = describeFile(pending.file);
    const { newSheet } = pending.plan;
    /* Node Tracking của bàn mapping đọc qua toạ độ của file cũ — dựng lại theo file mới. */
    const { canvas, staleTables } = refreshCanvasTracking(result.extract.canvas, {
      fileName: meta.name,
      workbook: pending.books[1],
      sheet: newSheet,
      rows: withEdits(newSheet.rows, result.extract.edits?.[newSheet.name]),
      mapping: result.extract.mapping,
    });
    const { records, edits } = result.report;
    /* Chữ và ảnh đếm riêng, như bảng xem trước: đổi sang CSV là mọi mã mất ảnh cùng lúc. */
    const textChanged = records.changed.filter((c) => c.diffs.some((d) => !d.path.endsWith('.images'))).length;
    const summary = {
      changed: textChanged,
      imagesOnly: records.changed.length - textChanged,
      arrived: records.arrived.length,
      gone: records.gone.length,
      editsKept: edits.kept,
      editsLost: edits.lost.length,
    };

    setProjects((current) => current.map((project) => {
      if (project.id !== pending.projectId) return project;
      const { patch } = remapProjectKeys(project, result.keyMap);
      return {
        ...project,
        ...patch,
        history: pushStep(project.history, project.extract, { ...result.extract, canvas }, {
          level: summary.changed || summary.arrived || summary.gone || summary.imagesOnly ? 'ok' : 'info',
          mark: true,
          title: `Đồng bộ Tracking: ${summary.changed} mã đổi chữ`,
          detail: `${pending.oldName} → ${meta.name}; ${summary.arrived} mã mới, ${summary.gone} mã không còn, giữ ${summary.editsKept} ô sửa tay.`,
        }),
        sources: { ...project.sources, tracking: [{ ...meta, storedName: upload.storedName, updatedAt: meta.addedAt }] },
        extract: {
          ...result.extract,
          canvas,
          trackingUpdates: [
            ...(project.extract?.trackingUpdates || []).slice(-9),
            { at: new Date().toISOString(), from: pending.oldName, to: meta.name, ...summary },
          ],
        },
      };
    }));

    const parts = [`${summary.changed} mã đổi chữ`, `${summary.arrived} mã mới`, `${summary.gone} mã không còn`, `giữ ${summary.editsKept} ô sửa tay`];
    if (summary.imagesOnly) parts.push(`${summary.imagesOnly} mã chỉ đổi số ảnh`);
    if (summary.editsLost) parts.push(`${summary.editsLost} ô sửa tay không còn chỗ (đã lưu danh sách)`);
    if (staleTables) parts.push(`${staleTables} bảng phụ trên bàn mapping còn trỏ file cũ`);
    setNotice(`Tracking ${pending.oldName} → ${meta.name}: ${parts.join(', ')}. Vùng, mapping và đơn mapping giữ nguyên.`);
    closeTrackingUpdate();
  }

  function replaceTrackingFromUpdate() {
    const pending = trackingUpdate;
    closeTrackingUpdate();
    if (pending) addSourceFiles(pending.projectId, 'tracking', [pending.file], { replace: true });
  }

  function dropUnusable(projectId, kindKey) {
    setProjects((current) => current.map((project) => (project.id === projectId
      ? {
        ...project,
        sources: { ...project.sources, [kindKey]: (project.sources[kindKey] || []).filter((file) => file.storedName) },
      }
      : project)));
    setNotice('Đã bỏ các mục không có file trên server.');
  }

  function clearSource(projectId, kindKey) {
    deleteUploads(projectId, kindKey);
    setProjects((current) => current.map((project) => (project.id === projectId
      ? {
        ...project,
        sources: { ...project.sources, [kindKey]: [] },
        extract: kindKey === 'tracking' ? null : project.extract,
      }
      : project)));
  }

  function renameSourceFile(projectId, kindKey, fileName, displayName) {
    setProjects((current) => current.map((project) => {
      if (project.id !== projectId) return project;
      const files = project.sources[kindKey] || [];
      return {
        ...project,
        sources: {
          ...project.sources,
          [kindKey]: files.map((file) => (
            (file.storedName || file.name) === fileName
              ? { ...file, displayName: displayName.trim() || fileStem(file.name) }
              : file
          )),
        },
      };
    }));
  }

  function updatePrefs(patch) {
    setPrefs((current) => cleanPrefs({ ...current, ...patch }));
  }

  const shared = {
    projects,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    createProject,
    deleteProject,
    reorderProject,
    addSourceFiles,
    trackingUpdate,
    applyTrackingUpdate,
    cancelTrackingUpdate: closeTrackingUpdate,
    replaceTrackingFromUpdate,
    startTrackingUpdate,
    clearSource,
    renameSourceFile,
    dropUnusable,
    patchProject,
    patchExtract,
    setActiveModule,
    setNotice,
    canExtract,
    store,
  };

  return (
    <main
      className={`ti-shell theme-${prefs.theme}`}
      style={{ '--ui-scale': prefs.scale, '--tint': prefs.tint }}
    >
      <header className="ti-topbar">
        <div className="ti-brand">
          <span className="brand-mark">MAT</span>
          <strong>Ti-MAT</strong>
        </div>
        <div className="topbar-project no-fix">
          <span>Dự án</span>
          <strong>{activeProject?.name || 'Chưa chọn'}</strong>
        </div>
        <div className="topbar-spacer" />
        <SharedKnowledge />
        <button
          className={prefsOpen ? 'ghost-action active no-fix' : 'ghost-action no-fix'}
          type="button"
          onClick={() => setPrefsOpen((current) => !current)}
        >
          <Palette size={15} /> Giao diện
        </button>
        {updateAvailable && updateStatus && (
          <button
            className={`ghost-action no-fix update-chip${updateStatus.update ? ' has-update' : ''}${updateOpen ? ' active' : ''}`}
            type="button"
            title={updateStatus.update
              ? `Có bản ${updateStatus.update.version} trong ${updateStatus.folder}`
              : `Đang chạy bản mới nhất (${updateStatus.current})`}
            onClick={() => { setUpdateOpen((current) => !current); refreshUpdate(); }}
          >
            {updateStatus.update
              ? <><ArrowUpCircle size={15} /> Bản {updateStatus.update.version}</>
              : <>v{updateStatus.current}</>}
          </button>
        )}
      </header>

      {updateOpen && updateAvailable && (
        <UpdatePanel status={updateStatus} refresh={refreshUpdate} onClose={() => setUpdateOpen(false)} />
      )}

      {prefsOpen && <AppearancePanel prefs={prefs} updatePrefs={updatePrefs} onClose={() => setPrefsOpen(false)} />}

      <p className="action-notice no-fix">{notice}</p>
      <History steps={activeProject?.history || []} onRestore={restoreStep} />

      <div className="ti-layout">
        <nav className="module-rail no-fix">
          <div className="rail-title">Quy trình</div>
          {modules.map(([key, label, Icon]) => {
            /* Đổ SPEC chỉ cần Tracking + mẫu SPEC, không cần Form. */
            const locked = (key === 'extract' && !canExtract)
              || (key === 'spec' && !(activeProject?.sources?.tracking || []).length);
            return (
              <button
                key={key}
                className={activeModule === key ? 'module-item active' : 'module-item'}
                type="button"
                disabled={locked}
                title={locked ? 'Cần nạp Tracking và Form cho dự án trước' : label}
                onClick={() => setActiveModule(key)}
              >
                <Icon size={18} />
                <span>{label}</span>
                {locked && <small>Khoá</small>}
              </button>
            );
          })}
        </nav>

        <section className="main-board">
          {activeModule === 'dashboard' && <Dashboard {...shared} />}
          {activeModule === 'input' && <InputStage {...shared} />}
          {activeModule === 'extract' && <ExtractStage {...shared} />}
          {activeModule === 'spec' && <SpecPour {...shared} downloadBlob={downloadBlob} />}
        </section>

      </div>
    </main>
  );
}

function AppearancePanel({ prefs, updatePrefs, onClose }) {
  return (
    <section className="appearance-panel no-fix">
      <div className="panel-title">
        <span>Tuỳ chỉnh giao diện</span>
        <button type="button" onClick={onClose}>Đóng</button>
      </div>

      <div className="appearance-row">
        <span>Chế độ</span>
        <div className="appearance-segment">
          <button
            className={prefs.theme === 'dark' ? 'active' : ''}
            type="button"
            onClick={() => updatePrefs({ theme: 'dark' })}
          >
            Tối
          </button>
          <button
            className={prefs.theme === 'light' ? 'active' : ''}
            type="button"
            onClick={() => updatePrefs({ theme: 'light' })}
          >
            Sáng
          </button>
        </div>
      </div>

      <label className="appearance-row">
        <span>Scale màn hình</span>
        <div className="scale-control">
          <input
            type="range"
            min="0.85"
            max="1.2"
            step="0.05"
            value={prefs.scale}
            onChange={(event) => updatePrefs({ scale: event.target.value })}
          />
          <strong>{Math.round(prefs.scale * 100)}%</strong>
        </div>
      </label>

      <div className="appearance-row">
        <span>Màu chủ đạo</span>
        <div className="tint-options">
          {tintOptions.map((color) => (
            <button
              key={color}
              className={prefs.tint.toLowerCase() === color ? 'active' : ''}
              type="button"
              style={{ '--swatch': color }}
              title={color}
              onClick={() => updatePrefs({ tint: color })}
            />
          ))}
          <input
            type="color"
            value={prefs.tint}
            onChange={(event) => updatePrefs({ tint: event.target.value })}
            title="Chọn màu khác"
          />
        </div>
      </div>
    </section>
  );
}

/* ---------------- Dashboard ---------------- */

function Dashboard({
  projects, activeProject, activeProjectId, setActiveProjectId, createProject, patchProject,
  deleteProject, reorderProject, setActiveModule,
}) {
  const [newProjectName, setNewProjectName] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');
  const selectedProject = activeProject || projects[0] || null;

  const totals = useMemo(() => {
    const sourcesLoaded = projects.reduce((sum, project) => sum + projectReadiness(project).filled, 0);
    const files = projects.reduce(
      (sum, project) => sum + sourceKinds.reduce((inner, kind) => inner + (project.sources[kind.key] || []).length, 0),
      0,
    );
    return {
      sourcesLoaded,
      files,
      ready: projects.filter(isProjectReady).length,
      mapped: projects.filter((project) => countMapped(project) > 0).length,
    };
  }, [projects]);

  function startEdit(project) {
    setEditingId(project.id);
    setEditingName(project.name);
  }

  function saveEdit(project) {
    const clean = editingName.trim();
    if (clean) patchProject(project.id, { name: clean, updatedAt: new Date().toISOString() });
    setEditingId(null);
    setEditingName('');
  }

  function quickCreate(event) {
    event.preventDefault();
    createProject(newProjectName);
    setNewProjectName('');
  }

  return (
    <section className="board" data-fix-context="Dashboard" data-fix-kind="module">
      <div className="board-heading">
        <div>
          <span className="eyebrow">Dashboard</span>
          <h2>Tổng thể khối lượng công việc MAT</h2>
          <p>Theo dõi toàn bộ dự án MAT đang chạy và mức độ sẵn sàng của dữ liệu nguồn.</p>
        </div>
        <form className="dashboard-create no-fix" onSubmit={quickCreate} data-fix-context="Dashboard - tao du an" data-fix-kind="project">
          <input
            type="text"
            value={newProjectName}
            onChange={(event) => setNewProjectName(event.target.value)}
            placeholder="Tên dự án mới"
          />
          <button className="primary-action" type="submit"><Plus size={15} /> Tạo</button>
        </form>
      </div>

      <div className="stat-grid">
        <Stat label="Dự án" value={projects.length} hint="đang theo dõi" context="Dashboard - so du an" />
        <Stat label="Đủ nguồn" value={totals.ready} hint={`trên ${projects.length}`} context="Dashboard - du an du nguon" />
        <Stat label="Đã mapping" value={totals.mapped} hint={`trên ${projects.length}`} context="Dashboard - du an da mapping" />
        <Stat label="File nguồn" value={totals.files} hint="đã lưu" context="Dashboard - file nguon" />
      </div>

      {projects.length === 0 ? (
        <div className="empty-state">
          <p>Chưa có dự án nào.</p>
          <button className="primary-action" type="button" onClick={() => setActiveModule('input')}>
            <Plus size={16} /> Tạo dự án ở Input
          </button>
        </div>
      ) : (
        <>
          <div className="dashboard-workspace">
            <div>
              <h3 className="section-title">Tiến độ theo dự án</h3>
              <div className="project-board" data-fix-context="Dashboard - danh sach du an" data-fix-kind="list">
                {projects.map((project) => (
                  <ProjectDashboardCard
                    key={project.id}
                    project={project}
                    active={project.id === activeProjectId}
                    editing={editingId === project.id}
                    editingName={editingName}
                    setEditingName={setEditingName}
                    onSelect={() => setActiveProjectId(project.id)}
                    onStartEdit={() => startEdit(project)}
                    onSaveEdit={() => saveEdit(project)}
                    onCancelEdit={() => setEditingId(null)}
                    onDelete={() => deleteProject(project.id)}
                    onDropOn={(fromId) => reorderProject(fromId, project.id)}
                  />
                ))}
              </div>
            </div>

            {selectedProject && (
              <ProjectHealthPanel
                project={selectedProject}
                setActiveProjectId={setActiveProjectId}
                setActiveModule={setActiveModule}
              />
            )}
          </div>
        </>
      )}

      <p className="board-note">
        Số liệu chỉ phản ánh những gì đã thực sự nạp và map. Các chỉ số QC và xuất form sẽ bổ sung ở chặng sau.
      </p>
    </section>
  );
}

function Stat({ label, value, hint, context }) {
  return (
    <article className="stat-card" data-fix-context={context} data-fix-kind="stat">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{hint}</small>
    </article>
  );
}

/* ---------------- Input ---------------- */

function InputStage({
  projects, activeProject, setActiveProjectId, createProject, deleteProject,
  addSourceFiles, clearSource, renameSourceFile, dropUnusable, setActiveModule, canExtract, store,
  trackingUpdate, applyTrackingUpdate, cancelTrackingUpdate, replaceTrackingFromUpdate,
}) {
  const [name, setName] = useState('');

  return (
    <section className="board" data-fix-context="Input" data-fix-kind="module">
      <div className="board-heading">
        <div>
          <span className="eyebrow">Input</span>
          <h2>Nạp cơ sở dữ liệu đầu vào</h2>
          <p>Khởi tạo dự án, rồi nạp Tracking và Form. Spec gốc là nguồn bổ sung, có thì ưu tiên.</p>
        </div>
      </div>

      <form
        className="create-project no-fix"
        data-fix-context="Input - tao du an"
        data-fix-kind="form"
        onSubmit={(event) => { event.preventDefault(); createProject(name); setName(''); }}
      >
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Tên dự án mới..." />
        <button className="primary-action" type="submit"><Plus size={16} /> Tạo dự án</button>
      </form>

      {projects.length > 0 && (
        <div className="project-chips" data-fix-context="Input - danh sach du an" data-fix-kind="list">
          {projects.map((project) => (
            <button
              key={project.id}
              className={project.id === activeProject?.id ? 'chip active no-fix' : 'chip no-fix'}
              type="button"
              onClick={() => setActiveProjectId(project.id)}
            >
              <span>{project.name}</span>
              <small>{projectReadiness(project).filled}/{requiredKinds.length}</small>
            </button>
          ))}
        </div>
      )}

      {!activeProject ? (
        <div className="empty-state"><p>Chưa chọn dự án. Tạo mới hoặc chọn một dự án ở trên để nạp nguồn.</p></div>
      ) : (
        <>
          {trackingUpdate && trackingUpdate.projectId === activeProject.id && (
            <TrackingUpdate
              key={`${trackingUpdate.file.name}-${trackingUpdate.status}`}
              update={trackingUpdate}
              onApply={applyTrackingUpdate}
              onCancel={cancelTrackingUpdate}
              onReplace={replaceTrackingFromUpdate}
            />
          )}
          <div className="source-grid">
            {sourceKinds.map((kind) => (
              <SourceCard
                key={kind.key}
                kind={kind}
                files={activeProject.sources[kind.key] || []}
                onFiles={(files) => addSourceFiles(activeProject.id, kind.key, files)}
                onClear={() => clearSource(activeProject.id, kind.key)}
                onRename={(fileName, displayName) => renameSourceFile(activeProject.id, kind.key, fileName, displayName)}
                onDropUnusable={() => dropUnusable(activeProject.id, kind.key)}
              />
            ))}
          </div>

          <SourceIntegrityPanel project={activeProject} onOpenExtract={() => setActiveModule('extract')} />

          {canExtract && (
            <div className="stage-cta no-fix" data-fix-context="Input - chuyen chang" data-fix-kind="cta">
              <div>
                <strong>Đã đủ nguồn bắt buộc</strong>
                <small>Tracking và Form đã sẵn sàng. Spec riêng nếu chưa nạp thì Ti-MAT sẽ crop từ Tracking.</small>
              </div>
              <button className="primary-action" type="button" onClick={() => setActiveModule('extract')}>
                Trích lọc &amp; Mapping <ArrowRight size={16} />
              </button>
            </div>
          )}

          <div className="project-footer no-fix">
            <span>Dự án: <strong>{activeProject.name}</strong></span>
            <button className="danger-action" type="button" onClick={() => deleteProject(activeProject.id)}>
              <Trash2 size={14} /> Xoá dự án
            </button>
          </div>
        </>
      )}

      <p className="board-note">
        {store.status === 'file'
          ? 'File nguồn được lưu thật vào thư mục dự án (data/uploads), nên chặng trích lọc đọc lại được sau khi tải lại trang.'
          : 'Chưa nối được server dự án nên chưa lưu được file nguồn. Chạy npm.cmd run dev rồi tải lại trang.'}
      </p>
      {activeProject?.history?.length > 0 && (
        <section className="activity-panel no-fix" data-fix-context="Input - lich su" data-fix-kind="history">
          <div>
            <span className="eyebrow">Lịch sử</span>
            <h3>Các bước gần nhất</h3>
          </div>
          {/* Chỉ để đọc; chỗ bấm quay về là dải Lịch sử trên đầu màn hình. */}
          <ul>
            {activeProject.history.slice(0, 8).map((item) => (
              <li key={item.id} className={`activity-${item.level || 'info'}`}>
                <strong>{stepTime(item)} · {item.title}</strong>
                {item.detail && <span>{item.detail}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function SourceCard({ kind, files, onFiles, onClear, onRename, onDropUnusable }) {
  const inputRef = useRef(null);
  const filesRef = useRef(null);
  const Icon = kind.icon;
  const loaded = files.length > 0;
  const stale = unusableFiles(files);

  return (
    <article
      className={loaded ? 'source-card loaded' : 'source-card'}
      data-fix-context={`Input - ${kind.label}`}
      data-fix-kind="import"
      data-fix-field={kind.key}
    >
      <header>
        <Icon size={20} />
        <div>
          <strong>{kind.label}</strong>
          <small>{kind.hint}</small>
        </div>
        {loaded ? <CheckCircle2 size={18} className="ok" /> : <span />}
      </header>

      <input
        ref={inputRef}
        className="hidden-input"
        type="file"
        accept={kind.accept}
        multiple={kind.multiple}
        {...(kind.directory ? { webkitdirectory: '', directory: '' } : {})}
        onChange={(event) => { onFiles(event.target.files); event.target.value = ''; }}
      />

      {/*
        * Spec gốc có khi là cả thư mục, có khi là đúng một file.
        *
        * Chỉ để nút "Chọn thư mục" thì người có mỗi bản PDF tổng phải tạo một
        * thư mục rỗng để bỏ nó vào — một thao tác thừa sinh ra từ giới hạn của
        * ô chọn file, không phải từ công việc.
        */}
      {kind.alsoFiles && (
        <input
          ref={filesRef}
          className="hidden-input"
          type="file"
          accept={kind.accept}
          multiple
          onChange={(event) => { onFiles(event.target.files); event.target.value = ''; }}
        />
      )}

      <div className="source-actions no-fix">
        <button className="primary-action" type="button" onClick={() => inputRef.current?.click()}>
          {kind.directory ? <FolderOpen size={15} /> : <Upload size={15} />}
          <span>{kind.directory ? 'Chọn thư mục' : 'Chọn file'}</span>
        </button>
        {kind.alsoFiles && (
          <button className="secondary-action" type="button" onClick={() => filesRef.current?.click()}>
            <Upload size={15} />
            <span>Chọn file</span>
          </button>
        )}
        {loaded && <button className="secondary-action" type="button" onClick={onClear}>Xoá</button>}
      </div>

      {stale.length > 0 && (
        <div className="stale-note">
          <span>{stale.length} mục chưa có file trên server (nạp trước khi Ti-MAT biết lưu file).</span>
          <button className="secondary-action" type="button" onClick={onDropUnusable}>Bỏ các mục này</button>
        </div>
      )}

      {loaded ? (
        <ul className="file-list">
          {files.map((file, index) => {
            const fileName = file.storedName || file.name;
            const canRename = kind.key === 'spec' && isImageFile(file);
            return (
            <li key={`${file.name}-${index}`}>
              <div className="file-main">
                <span title={file.path || file.name}>{file.path || file.name}</span>
                {canRename && (
                  <input
                    className="file-alias no-fix"
                    type="text"
                    value={file.displayName || fileStem(file.name)}
                    onChange={(event) => onRename(fileName, event.target.value)}
                    placeholder="Tên vật liệu / mã MAT"
                    aria-label={`Tên vật liệu cho ${file.name}`}
                  />
                )}
              </div>
              <em>{formatBytes(file.size)}</em>
            </li>
            );
          })}
        </ul>
      ) : (
        <p className="source-empty">Chưa nạp nguồn này.</p>
      )}
    </article>
  );
}

function SourceIntegrityPanel({ project, onOpenExtract }) {
  const trackingCount = project.sources.tracking?.length || 0;
  const specFiles = project.sources.spec || [];
  /*
   * Bảng này chỉ nói được về **file đã nạp**, không nói về kết quả cắt.
   *
   * Ảnh cắt từ spec gốc sống trong phiên làm việc chứ không lưu xuống dự án,
   * nên đếm kết quả ở đây bao giờ cũng ra 0 — một con số luôn sai còn tệ hơn
   * không có. Thứ nó biết chắc là dự án đang có những file spec loại gì.
   */
  const specByKind = specFiles.reduce((acc, file) => {
    const kind = specFileKind(file.storedName || file.name);
    acc[kind] = (acc[kind] || 0) + 1;
    return acc;
  }, {});
  const cropable = (specByKind.pdf || 0) + (specByKind.excel || 0);
  const specSummary = [
    specByKind.pdf && `${specByKind.pdf} PDF`,
    specByKind.excel && `${specByKind.excel} Excel`,
    specByKind.image && `${specByKind.image} ảnh`,
    specByKind.word && `${specByKind.word} Word`,
    specByKind.other && `${specByKind.other} khác`,
  ].filter(Boolean).join(' · ');
  const formCount = project.sources.form?.length || 0;
  const ready = trackingCount > 0 && formCount > 0;
  return (
    <section className="integrity-panel" data-fix-context="Input - kiem soat Spec va Tracking" data-fix-kind="audit">
      <div>
        <span className="eyebrow">Kiểm soát Spec ↔ Tracking</span>
        <h3>Không tự cho qua khi dữ liệu chưa đủ chứng cứ</h3>
        <p>
          Có Spec riêng thì Ti-MAT ưu tiên quét Spec. Nếu chưa nạp Spec, Ti-MAT lấy ảnh/dòng ngay trong Tracking
          để crop theo mã vật liệu. Mọi nguồn đều được ghi rõ để người duyệt biết ảnh đang đến từ đâu.
        </p>
      </div>
      <div className="integrity-grid">
        <IntegrityItem ok={trackingCount > 0} label="Tracking" value={trackingCount ? `${trackingCount} file` : 'thiếu'} />
        <IntegrityItem ok label="Nguồn crop spec" value={specSummary || 'fallback từ Tracking'} />
        {/*
          * PDF và Excel là hai loại cắt được **nguyên dòng** của mã. Ảnh rời
          * chỉ khớp được bằng tên file và không mang ghi chú trên bản gốc, nên
          * chúng được đếm riêng chứ không gộp vào cho đẹp con số.
          */}
        <IntegrityItem
          ok={cropable > 0 || trackingCount > 0}
          label="Cắt được theo mã"
          value={cropable ? `${cropable} file spec` : 'từ Tracking'}
        />
        <IntegrityItem ok={formCount > 0} label="Form MAT" value={formCount ? `${formCount} file` : 'thiếu'} />
      </div>
      <button className="secondary-action no-fix" type="button" onClick={onOpenExtract} disabled={!ready}>
        Mở Trích lọc để đối chiếu
      </button>
    </section>
  );
}

function IntegrityItem({ ok, label, value }) {
  return (
    <div className={ok ? 'integrity-item ok' : 'integrity-item warn'}>
      {ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

/* ---------------- Trích lọc & Mapping ---------------- */

/* Bố cục ô vàng đã lưu của dự án (1.1.5: cấp dự án; 1.1.4 từng lưu trong `extract`). */
const savedSlotLayout = (project) => project?.formSlotLayout || project?.extract?.slotLayout || null;

/*
 * `setNotice` đi cùng `shared` từ App nhưng trước đây không được nhận ở đây —
 * Lưu đơn / Áp đơn / Bỏ đơn / báo mất mối nối đều ném ReferenceError (có từ
 * 1.0.0, lộ ra khi thử nút "Nhận lại theo tiêu đề" trong sandbox 1.1.0).
 */
/*
 * Workbook Tracking đang mở, sống qua các lần đổi chặng.
 *
 * `ExtractStage` bị tháo ra mỗi khi rời chặng. Trước đây quay lại là tải lại
 * nguyên tệp (80–170 MB), đọc lại từ đầu, và **bản cũ không bao giờ được thả**
 * nên mọi blob ảnh của nó nằm lại trong RAM — đổi chặng càng nhiều app càng ì.
 * Khoá gồm cả phiên bản tệp, nên nạp REV mới vẫn đọc lại đúng.
 */
const trackingBook = { key: '', book: null };

function ExtractStage({
  activeProject, patchProject, patchExtract, setActiveModule, setNotice,
  trackingUpdate, applyTrackingUpdate, cancelTrackingUpdate, replaceTrackingFromUpdate, startTrackingUpdate,
}) {
  const [workbook, setWorkbook] = useState(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const [tab, setTab] = useState('tracking');
  // The chosen material is shared by all three tabs so they can hand off to each other.
  const [selectedKey, setSelectedKey] = useState(null);
  /*
   * Ảnh cắt từ spec gốc, giữ trong phiên làm việc.
   *
   * Không lưu xuống đĩa: 70 ảnh PNG là hơn chục megabyte, mà dựng lại chỉ mất
   * vài giây và luôn khớp với bản spec đang nạp — bản lưu cũ thì không.
   */
  const [specCrops, setSpecCrops] = useState(null);
  const [syncView, setSyncView] = useState('synced');
  const [exportState, setExportState] = useState({ busy: false, message: '' });
  const [crossRefOpen, setCrossRefOpen] = useState(true);

  const trackingFile = activeProject?.sources.tracking?.[0] || null;
  const config = activeProject?.extract || null;

  /*
   * Mẫu tự học (1.3.42, user 27/11 — "học từ lựa chọn, chỉ gợi ý").
   *
   * Kho `learning` nằm trên máy. Dự án nào bật "Dùng mẫu đã học" thì bộ nhận
   * dòng theo nội dung cộng điểm theo những dòng người dùng đã chỉ ra. Đặt ngay
   * trong lượt vẽ (không đợi effect) để bản xem thử và bộ xuất của cùng lượt
   * nhận dòng một kiểu. `learnTag` đổi thì danh sách mã được dựng lại, nên mọi
   * con số "ra chữ ở n mã" tính lại theo mẫu mới.
   */
  const [learning, setLearning] = useState(emptyLearning);
  const learnOn = !!config?.learnLines;
  const learnScorer = useMemo(() => learningScorer(learning), [learning]);
  const learnTag = learnOn && learnScorer
    ? `on-${learning.lines.length}-${learning.lines.reduce((a, x) => a + (x.count || 0), 0)}`
    : 'off';
  useMemo(() => setDetailLearning(learnOn ? learnScorer : null), [learnOn, learnScorer]);
  const storedName = trackingFile?.storedName || trackingFile?.name;
  const trackingVersion = [
    storedName,
    trackingFile?.updatedAt || trackingFile?.addedAt || '',
    trackingFile?.size || '',
  ].join('|');
  const specTexts = activeProject?.specTexts || EMPTY_MAP;
  /*
   * Sheet người dùng đã ẩn trong Ti-MAT không được đọc (`trackingSheetFilter`),
   * nên ẩn hay hiện lại một sheet phải đọc lại file — đây là khoá của việc ấy.
   */
  const userHiddenSheets = JSON.stringify(config?.sheetView?.hidden || []);

  // Read the stored Tracking workbook whenever the project, the file or the hidden sheets change.
  useEffect(() => {
    let cancelled = false;
    setWorkbook(null);
    setError('');
    if (!activeProject || !trackingFile) return undefined;

    // Projects created before file upload existed hold metadata but no bytes.
    if (!trackingFile.storedName) { setStatus('not-stored'); return undefined; }
    if (!isReadableWorkbook(storedName)) { setStatus('unsupported'); return undefined; }

    const cacheKey = `${activeProject.id}|${trackingVersion}|${userHiddenSheets}`;
    if (trackingBook.key === cacheKey) {
      setWorkbook(trackingBook.book);
      setStatus('ready');
      return undefined;
    }

    setStatus('loading');
    fetchFile(activeProject.id, 'tracking', storedName)
      .then((buffer) => readWorkbook(buffer, storedName, {
        skipSheet: trackingSheetFilter({ selected: config?.sheet, userHidden: config?.sheetView?.hidden }),
      }))
      .then((result) => {
        if (cancelled) { releaseWorkbook(result); return; }
        if (trackingBook.book !== result) releaseWorkbook(trackingBook.book);
        trackingBook.key = cacheKey;
        trackingBook.book = result;
        setWorkbook(result);
        setStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setStatus('error');
      });
    return () => { cancelled = true; };
  }, [activeProject?.id, trackingVersion, userHiddenSheets]);

  const sheet = useMemo(() => {
    if (!workbook) return null;
    return workbook.sheets.find((item) => item.name === config?.sheet) || pickDataSheet(workbook.sheets);
  }, [workbook, config?.sheet]);

  /* Giữ danh tính giữa các lần render: lưới dựa vào đó để không vẽ lại cả bảng. */
  const imageColumns = useMemo(() => (config?.mapping
    ? { [config.mapping.contract?.imageRef]: 'contract', [config.mapping.proposal?.image]: 'proposal' }
    : {}), [config?.mapping]);

  // Seed the config once the workbook is readable so the user starts from a guess.
  useEffect(() => {
    /*
     * Dựng khi **chưa có mapping**, không phải khi `extract` rỗng: một phần cấu
     * hình (vd. bố cục ô vàng 1.1.4 lưu trong `extract`) có thể có trước khi
     * Tracking đọc xong — trước đây nó làm dự án mới không bao giờ được dựng vùng.
     */
    if (!activeProject || !sheet || config?.mapping) return;
    const headerRow = guessHeaderRow(sheet.rows);
    const columns = sheetColumns(sheet.rows, headerRow, sheet.images);
    const zones = guessZones(sheet.rows, headerRow, columns, headerColours(sheet, headerRow), bannersAbove(sheet, headerRow));
    patchProject(activeProject.id, {
      extract: { ...(config || {}), sheet: sheet.name, headerRow, zones, mapping: guessZoneMapping(columns, zones, sheet.rows, headerRow), updatedAt: new Date().toISOString() },
    });
  }, [activeProject?.id, sheet, config]);

  /*
   * Vá cấu hình vùng cũ chưa tách khối cuối (L:O).
   *
   * Cấu hình lưu trước đây để `reviewStart` bằng đúng số cột, tức khối "Khác"
   * rỗng và bốn cột Leadtime / CO&CQ / REMARKS / NOTE nằm nhầm trong Đệ trình.
   * Vì không cột nào trong đó được gán trường, cột NOTE — câu đánh giá gửi chủ
   * đầu tư — không đi tới đâu, và mọi sheet MAT xuất ra có ô Đánh giá trắng.
   *
   * Chỉ đụng vào đúng khối này: mapping của Chung / Đề bài / Đệ trình giữ
   * nguyên, chỉ những cột vừa chuyển sang khối mới bị gỡ khỏi Đệ trình.
   *
   * 1.3.12 (user 26/09, “app chạy rất chậm”): chỉ ghi khi **kết quả khác bản
   * đang có**. Trước đây điều kiện dừng là “khối Thoả thuận còn rỗng”, mà
   * Tracking 8412 không có cột nào thuộc khối đó — đoán lại vẫn ra rỗng, nên
   * lần vá nào cũng ghi `extract` mới, `mapping` mới, và `useEffect` này lại
   * chạy tiếp: một vòng lặp vô tận. Đo trên dự án 010: mỗi vòng dựng lại bản
   * ghi (40 ms), tính lại bàn mapping (1,2 s) và đánh giá lại từng dòng
   * (0,8 s) — đó chính là cảm giác “bấm một cái đợi ba giây”.
   */
  useEffect(() => {
    if (!activeProject || !sheet || !config?.zones || !config?.mapping) return;
    const headerRow = config.headerRow ?? 0;
    const columns = sheetColumns(sheet.rows, headerRow, sheet.images);
    const healed = healZones(config.zones, columns, headerColours(sheet, headerRow));

    const guessed = guessZoneMapping(columns, healed, sheet.rows, headerRow);
    const zonesChanged = healed !== config.zones;
    const proposal = zonesChanged
      ? guessed.proposal
      : Object.fromEntries(
        Object.entries(config.mapping.proposal || {}).filter(([, index]) => index < healed.reviewStart),
      );
    const agreement = Object.keys(config.mapping.agreement || {}).length
      ? config.mapping.agreement
      : guessed.agreement;
    const mapping = { ...config.mapping, agreement, proposal, review: guessed.review };
    /* Không có gì đổi thì không ghi — ghi là kéo theo một vòng render nữa. */
    if (!zonesChanged && sameMapping(mapping, config.mapping)) return;
    patchProject(activeProject.id, {
      extract: {
        ...config,
        zones: healed,
        mapping,
        updatedAt: new Date().toISOString(),
      },
    });
  }, [activeProject?.id, sheet, config?.zones, config?.mapping]);

  // The grid and every derived record read the same corrected rows.
  const editedSheet = useMemo(() => {
    if (!sheet) return null;
    const rows = withEdits(sheet.rows, config?.edits?.[sheet.name]);
    // Keep the file's own values so an edited cell can show and restore its origin.
    return { ...sheet, rows, originalRows: sheet.rows };
  }, [sheet, config?.edits]);

  const trackingColumns = useMemo(() => (
    editedSheet ? sheetColumns(editedSheet.rows, config?.headerRow ?? 0, editedSheet.images) : []
  ), [editedSheet, config?.headerRow]);

  /*
   * Cấu hình đã lưu lấy nhầm cột mã (dự án 001: cột "Code" là số thứ tự).
   * Không sửa ngầm — nói ra, và để người dùng bấm nhận lại.
   */
  /*
   * Soát phân nhóm cột (1.3.14): trước khi mapping, nói ra chỗ Ti-MAT hiểu
   * khác file. Đứng ở đây chứ không chỉ trong tab Tracking, vì người dùng hay
   * nhảy thẳng sang Mapping rồi ngồi sửa dây cho một bảng đọc sai từ gốc.
   */
  const groupingIssues = useMemo(() => (editedSheet && config?.mapping
    ? reviewGrouping({
      columns: trackingColumns,
      zones: config.zones,
      mapping: config.mapping,
      pinned: config.mappingPinned || [],
      rows: editedSheet.rows,
      headerRow: config.headerRow ?? 0,
    })
    : []), [editedSheet, trackingColumns, config?.zones, config?.mapping, config?.mappingPinned, config?.headerRow]);
  const groupingErrors = groupingIssues.filter((issue) => issue.level === 'error');

  const codeProblem = useMemo(() => (editedSheet && config?.mapping
    ? codeColumnProblem(editedSheet.rows, config.headerRow ?? 0, config.mapping, trackingColumns)
    : null), [editedSheet, config?.mapping, config?.headerRow, trackingColumns]);

  function relearnTracking() {
    if (!sheet) return;
    const headerRow = guessHeaderRow(sheet.rows);
    const columns = sheetColumns(sheet.rows, headerRow, sheet.images);
    const zones = guessZones(sheet.rows, headerRow, columns, headerColours(sheet, headerRow), bannersAbove(sheet, headerRow));
    const mapping = guessZoneMapping(columns, zones, sheet.rows, headerRow);
    updateConfig({ headerRow, zones, mapping });
    setNotice(`Đã nhận lại Tracking theo tiêu đề và nội dung cột: tiêu đề ở dòng ${headerRow + 1}, cột mã “${columns.find((c) => c.index === mapping.common.code)?.label || '—'}”.`);
  }

  const records = useMemo(() => {
    if (!editedSheet || !config?.mapping) return [];
    return buildRecords(
      dataRows(editedSheet.rows, config.headerRow ?? 0),
      config.mapping,
      imagesByCell(editedSheet.images),
      { fields: config.customFields || [], mapping: config.customMapping || {} },
      { splitCodes: !!config.splitCodes },
    );
  }, [editedSheet, config?.mapping, config?.headerRow, config?.customFields, config?.customMapping, config?.splitCodes]);


  /*
   * Bản ghi sau khi đồng bộ PMTK — "trạng thái xanh dương".
   *
   * Giá trị cũ **không bị xoá**: nó nằm lại ở `record.before`, nên chuyển qua
   * lại giữa hai trạng thái và so khác biệt lúc nào cũng được. Bản xuất luôn
   * lấy trạng thái đã đồng bộ, vì đó là bản mới nhất — nhưng người đọc màn hình
   * vẫn thấy được mình đang xem cái nào.
   *
   * Dòng phương án (`SA-LM01a`) chèn **ngay dưới mã gốc** để đọc liền mạch, và
   * cố ý **không mang `sourceRow`**: giá trị của nó đến từ PMTK chứ không từ
   * một dòng nào trong Tracking, nên bàn mapping phải bỏ qua nó thay vì đi đọc
   * nhầm dòng của mã gốc.
   */
  const rawSync = activeProject?.pmtkSync || null;
  /*
   * 1.2.8 (user 19/09, cột H SA-LM02): Tracking nạp **sau** lần đồng bộ PMTK
   * là bản mới hơn — chữ của nó thắng. Trước đây PMTK đồng bộ lúc 08:08 vẫn
   * phủ lên Tracking nạp lúc 14:27, nên lưới hiện khác file vừa upload.
   * Chỉ bỏ phần chữ (Chi tiết, Nhà cung cấp); ảnh mẫu, Mã NCC, trạng thái
   * duyệt PMTK vẫn giữ vì Tracking không có cột cho chúng.
   */
  const trackingAt = activeProject?.sources?.tracking?.[0]?.updatedAt || activeProject?.sources?.tracking?.[0]?.addedAt || '';
  const sync = useMemo(() => {
    if (!rawSync?.at || !trackingAt || Date.parse(trackingAt) <= Date.parse(rawSync.at)) return rawSync;
    const values = {};
    Object.entries(rawSync.values || {}).forEach(([code, v]) => {
      const { details, manufacturer, ...rest } = v;
      values[code] = { ...rest, supersededBy: 'tracking' };
    });
    return { ...rawSync, values, trackingNewer: trackingAt };
  }, [rawSync, trackingAt]);

  /*
   * Ảnh mẫu đã duyệt, nạp lại từ kho file của dự án.
   *
   * Cấu hình chỉ giữ tên file; blob và URL phải dựng lại mỗi phiên. Nạp một lần
   * khi mở dự án, và thu hồi URL khi đổi — không thu hồi thì mỗi lần đồng bộ
   * lại là rò thêm vài chục tấm ảnh trong bộ nhớ.
   */
  /*
   * Ảnh do người dùng tự chỉnh, theo mã vật liệu và theo bên.
   *
   * Ưu tiên cao nhất: cao hơn ảnh đồng bộ từ PMTK, cao hơn ảnh trong file gốc.
   * Ai đã sửa tay thì đó là quyết định cuối, và một lần đồng bộ sau không được
   * âm thầm ghi đè lên nó.
   */
  const [editedImages, setEditedImages] = useState({});
  /*
   * Giữ nguyên **định danh** của object khi dự án chưa có ảnh sửa tay.
   *
   * `activeProject?.imageEdits || {}` dựng một `{}` mới ở mỗi lần render, mà
   * `{}` ấy lại là dependency của effect ngay dưới — nên effect chạy lại sau
   * mỗi render, gọi `setEditedImages({})` với một `{}` mới nữa, và React render
   * tiếp. Vòng lặp ấy không hiện ra trên giao diện nhưng nó làm React huỷ cây
   * component đang chạy: một lần đồng bộ PMTK vừa lưu xong ba mươi mấy tấm ảnh
   * thì bị cắt ngang ngay trước lúc ghi kết quả, không để lại dấu vết nào.
   */
  const imageEdits = useMemo(() => activeProject?.imageEdits || EMPTY_EDITS, [activeProject?.imageEdits]);

  useEffect(() => {
    let cancelled = false;
    const urls = [];
    const jobs = Object.entries(imageEdits).flatMap(([key, sides]) =>
      Object.entries(sides || {}).map(([side, refs]) => [key, side, refs]));
    /* Đã rỗng thì thôi — đặt lại bằng một `{}` mới cũng là một lần render nữa. */
    if (!jobs.length) {
      setEditedImages((current) => (Object.keys(current).length ? {} : current));
      return undefined;
    }

    (async () => {
      const out = {};
      for (const [key, side, refs] of jobs) {
        const list = [];
        for (const ref of refs || []) {
          try {
            const buffer = await fetchFile(activeProject.id, 'images', ref.storedName);
            const blob = new Blob([buffer], { type: `image/${ref.ext === 'jpg' ? 'jpeg' : ref.ext}` });
            const url = URL.createObjectURL(blob);
            urls.push(url);
            list.push({ ...ref, blob, url, renderable: true, edited: true });
          } catch {
            /* File mất thì bỏ tấm đó, phần còn lại vẫn dùng được. */
          }
        }
        out[key] = { ...(out[key] || {}), [side]: list };
      }
      if (!cancelled) setEditedImages(out);
      else urls.forEach((u) => URL.revokeObjectURL(u));
    })();

    return () => { cancelled = true; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [imageEdits, activeProject?.id]);

  async function uploadImage(file) {
    const stamp = Date.now().toString(36);
    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
    const name = `${stamp}-${file.name}`;
    const result = await uploadFile(activeProject.id, 'images', new File([file], name, { type: file.type }));
    return result.ok ? { name, storedName: result.storedName, ext } : null;
  }

  async function setImagesFor(recordKey, side, list) {
    /*
     * Ảnh chưa có file thì phải lưu trước.
     *
     * Ảnh sẵn có trong ô đến từ chính workbook — chúng chỉ là blob trong bộ
     * nhớ, không có file nào trên đĩa. Ghi thẳng danh sách xuống cấu hình là
     * ghi tên một file không tồn tại: mở lại dự án thì đúng những tấm ảnh vốn
     * đã ở đó biến mất, còn tấm vừa thêm thì còn. Người dùng chỉ định thêm một
     * ảnh, không định xoá ảnh cũ.
     */
    const kept = [];
    for (const image of list) {
      if (image.storedName) { kept.push(image); continue; }
      if (!image.blob) continue;
      const saved = await uploadImage(new File([image.blob], image.name || 'anh.png', { type: image.blob.type }));
      if (saved) kept.push(saved);
    }

    const next = { ...imageEdits };
    const sides = { ...(next[recordKey] || {}) };
    sides[side] = kept.map(({ name, storedName, ext }) => ({ name, storedName, ext }));
    if (!sides[side].length) delete sides[side];
    if (Object.keys(sides).length) next[recordKey] = sides;
    else delete next[recordKey];
    patchProject(activeProject.id, { imageEdits: next });
  }

  const [syncImages, setSyncImages] = useState({});
  useEffect(() => {
    let cancelled = false;
    const urls = [];
    const refs = [
      ...Object.entries(sync?.values || {}).filter(([, v]) => v.images?.length),
      /* Ảnh của dòng phương án nạp lại cùng đường, khoá theo mã của chính nó. */
      ...(sync?.variants || []).filter((v) => v.images?.length).map((v) => [v.code, v]),
    ];
    if (!refs.length) { setSyncImages({}); return undefined; }

    (async () => {
      const out = {};
      for (const [code, value] of refs) {
        const list = [];
        for (const ref of value.images) {
          try {
            const buffer = await fetchFile(activeProject.id, 'pmtk', ref.storedName);
            const blob = new Blob([buffer], { type: `image/${ref.ext === 'jpg' ? 'jpeg' : ref.ext}` });
            const url = URL.createObjectURL(blob);
            urls.push(url);
            list.push({ name: ref.name, ext: ref.ext, blob, url, renderable: true, fromSync: true });
          } catch {
            /* Ảnh mất file thì bỏ qua tấm đó; phần còn lại vẫn dùng được. */
          }
        }
        if (list.length) out[code] = list;
      }
      if (!cancelled) setSyncImages(out);
      else urls.forEach((u) => URL.revokeObjectURL(u));
    })();

    return () => { cancelled = true; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [sync, activeProject?.id]);

  const buildSynced = (list, applySync) => {
    if (!sync && !Object.keys(editedImages).length) return list;
    const values = sync?.values || {};
    const byBase = new Map();
    (sync?.variants || []).forEach((v) => {
      if (!byBase.has(v.base)) byBase.set(v.base, []);
      byBase.get(v.base).push(v);
    });

    const out = [];
    records.forEach((record) => {
      /* Ảnh đã chỉnh tay thắng mọi nguồn khác, ở cả hai bên. */
      const edits = editedImages[record.key];
      if (edits) {
        record = {
          ...record,
          contract: edits.contract ? { ...record.contract, images: edits.contract } : record.contract,
          proposal: edits.proposal ? { ...record.proposal, images: edits.proposal } : record.proposal,
        };
      }
      const patch = values[record.code];
      const pictures = editedImages[record.key]?.proposal || syncImages[record.code];
      const merged = patch
        ? {
          ...record,
          proposal: {
            ...record.proposal,
            ...(patch.details !== undefined ? { details: patch.details } : {}),
            ...(patch.manufacturer !== undefined ? { manufacturer: patch.manufacturer } : {}),
            ...(patch.brand !== undefined ? { brand: patch.brand } : {}),
            ...(pictures?.length ? { images: pictures } : {}),
          },
          before: record.proposal,
          syncedAt: patch.at,
          approval: patch.approval || '',
        }
        : record;
      out.push(!applySync && patch ? { ...record, hasSync: true } : { ...merged, hasSync: !!patch });

      (byBase.get(record.code) || []).forEach((variant) => {
        /*
         * Phương án là **một vật liệu đầy đủ**, không phải một ghi chú của mã gốc.
         *
         * Nó giữ `sourceRow` của mã gốc vì đề bài của hai bên là một — spec
         * không đổi khi nhà thầu trình phương án B. Nhưng toàn bộ phần đệ
         * trình, kể cả ảnh mẫu đã duyệt, là của riêng nó; lấy lại ảnh của mã
         * gốc là dán bằng chứng của vật liệu này lên hồ sơ của vật liệu kia.
         */
        const pictures = editedImages[variant.code]?.proposal || syncImages[variant.code] || [];
        out.push({
          ...record,
          key: variant.code,
          code: variant.code,
          item: variant.description || record.item,
          location: variant.location || record.location,
          variantOf: record.code,
          proposal: {
            ...record.proposal,
            details: variant.details || record.proposal.details,
            manufacturer: variant.manufacturer || record.proposal.manufacturer,
            brand: variant.supplierCode || record.proposal.brand || '',
            images: pictures,
          },
          before: record.proposal,
          approval: variant.approval || '',
          hasSync: true,
        });
      });
    });
    return out;
  };

  /*
   * Hai tập, cố ý tách nhau.
   *
   * `syncedRecords` chạy theo nút chuyển trạng thái — đó là thứ **đang xem**.
   * `finalRecords` luôn là trạng thái đã đồng bộ — đó là thứ **sẽ xuất**.
   *
   * Nhập hai thứ này làm một thì ai đang xem "Đệ trình gốc" mà bấm xuất sẽ ra
   * file theo bản cũ, trong khi giao diện vừa nói bản xuất luôn dùng bản đã
   * đồng bộ. Xem là xem, xuất là xuất.
   */
  /*
   * Ô nào của sheet nguồn đang mang giá trị đã đồng bộ.
   *
   * Khoá là `dòng:cột` thật trong sheet, dựng từ `record.sourceRow` và cột mà
   * mapping vùng đệ trình đang trỏ tới. Nhờ vậy lưới hiện đúng ô, tô đúng màu,
   * mà không phải ghi gì vào file hay vào bản sửa của dự án.
   */
  /*
   * Dòng phương án cho **sheet nguồn**.
   *
   * Cùng dữ liệu với dòng phương án ở Form, nhưng ở đây phải xếp vào đúng cột
   * của file: mã vào cột mã, chi tiết vào cột đệ trình, nhà cung cấp vào cột
   * nhà cung cấp. Nhờ vậy nhìn xuống là thấy `SA-LM01a` nằm ngay dưới
   * `SA-LM01`, đúng như cách người ta trình bày trên giấy.
   */
  const variantRows = useMemo(() => {
    if (!sync?.variants?.length || !config?.mapping) return null;
    const cols = {
      code: config.mapping.common?.code,
      item: config.mapping.common?.item,
      location: config.mapping.common?.location,
      details: config.mapping.proposal?.details,
      manufacturer: config.mapping.proposal?.manufacturer,
      remarks: config.mapping.review?.remarks,
      evaluation: config.mapping.review?.evaluation,
    };
    const rowOf = new Map(records.filter((r) => r.code).map((r) => [r.code, r.sourceRow]));
    const map = new Map();
    sync.variants.forEach((variant) => {
      const at = rowOf.get(variant.base);
      if (at === undefined) return;
      const cells = [];
      if (cols.code !== undefined) cells[cols.code] = variant.code;
      if (cols.item !== undefined) cells[cols.item] = variant.description || variant.note || '';
      if (cols.location !== undefined) cells[cols.location] = variant.location || '';
      if (cols.details !== undefined) cells[cols.details] = variant.details || '';
      if (cols.manufacturer !== undefined) cells[cols.manufacturer] = variant.manufacturer || '';
      if (cols.remarks !== undefined) cells[cols.remarks] = variant.note || '';
      if (cols.evaluation !== undefined) cells[cols.evaluation] = variant.approval || '';
      if (!map.has(at)) map.set(at, []);
      map.get(at).push({ code: variant.code, cells });
    });
    return map.size ? map : null;
  }, [sync, records, config?.mapping]);

  const syncCells = useMemo(() => {
    if (!sync || syncView === 'proposal' || !config?.mapping) return null;
    const cols = config.mapping.proposal || {};
    const map = new Map();
    records.forEach((record) => {
      const patch = (sync.values || {})[record.code];
      if (!patch || record.sourceRow === undefined) return;
      if (patch.details !== undefined && cols.details !== undefined) {
        map.set(`${record.sourceRow}:${cols.details}`, patch.details);
      }
      if (patch.manufacturer !== undefined && cols.manufacturer !== undefined) {
        map.set(`${record.sourceRow}:${cols.manufacturer}`, patch.manufacturer);
      }
      /*
       * Ô ảnh được đánh dấu nhưng **không thay chữ**: giá trị của nó là ảnh, và
       * ảnh thì lưới đang vẽ từ chính workbook. Đặt chuỗi rỗng để ô vẫn tô màu
       * mà không đè mất tấm ảnh đang hiển thị.
       */
      if (syncImages[record.code]?.length && cols.image !== undefined) {
        map.set(`${record.sourceRow}:${cols.image}`, null);
      }
    });
    return map.size ? map : null;
  }, [sync, syncView, records, config?.mapping, syncImages]);

  const syncedRecords = useMemo(
    () => buildSynced(records, syncView !== 'proposal'),
    [records, sync, syncView, syncImages, editedImages],
  );
  const finalRecords = useMemo(
    /* Mảng mới mỗi lần tính lại: không có PMTK thì buildSynced trả đúng mảng cũ, và bật mẫu đã học sẽ không làm gì tính lại. */
    () => [...buildSynced(records, true)],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- learnTag: mẫu đã học đổi thì tính lại
    [records, sync, syncImages, editedImages, learnTag],
  );
  const comparisonMode = activeProject?.comparisonMode || 'contract-proposal';
  const syncedCompareRecords = useMemo(
    () => remapComparisonRecords(syncedRecords, comparisonMode),
    [syncedRecords, comparisonMode],
  );
  const finalCompareRecords = useMemo(
    () => remapComparisonRecords(finalRecords, comparisonMode),
    [finalRecords, comparisonMode],
  );

  /*
   * Vật liệu đang tắt, và tập thật sự được xuất.
   *
   * Một công tắc, một nghĩa: tắt là **không xuất sheet đó**. Mọi chỗ đếm sheet
   * đều đọc `exportRecords`, nên con số trên nút xuất, trong thông báo và trong
   * file luôn là cùng một con số — không có chỗ nào nói 70 trong khi file có 58.
   */
  const hiddenCodes = activeProject?.hiddenMaterials || EMPTY_LIST;
  const hiddenSet = useMemo(() => new Set(hiddenCodes), [hiddenCodes]);
  /*
   * Lọc theo trạng thái (user 13/09): chỉ xuất mã có trạng thái đã tích —
   * APPROVED, … — ở cột trạng thái của Tracking. Cùng một tập cho nút xuất,
   * thông báo, Double check và tab Form. Tắt lọc là xuất đủ như cũ.
   */
  const statusGuess = useMemo(
    () => (editedSheet ? guessStatusColumn(trackingColumns, editedSheet.rows, config?.headerRow ?? 0) : null),
    [editedSheet, trackingColumns, config?.headerRow],
  );
  const exportStatus = config?.exportStatus || null;
  const statusColumn = exportStatus && exportStatus.column !== undefined ? exportStatus.column : statusGuess;
  const statusValues = exportStatus?.on ? (exportStatus.values || []) : null;
  const statusStamp = statusValues ? statusValues.join('|') : null;
  const passesStatus = useMemo(() => {
    if (statusStamp === null) return () => true;
    const allowed = new Set(statusStamp ? statusStamp.split('|') : []);
    return (item) => allowed.has(recordStatus(item, statusColumn).key);
  }, [statusStamp, statusColumn]);
  const exportRecords = useMemo(
    () => finalCompareRecords.filter((item) => !hiddenSet.has(item.code || item.key) && passesStatus(item)),
    [finalCompareRecords, hiddenSet, passesStatus],
  );
  const skippedRecords = finalCompareRecords.length - exportRecords.length;
  /* Cùng luật với `exportRecords`, dạng hàm — bàn ô vàng lọc "Xem thử mã" bằng đúng hàm này. */
  const isExportedRecord = useCallback((item) => !hiddenSet.has(item.code || item.key) && passesStatus(item), [hiddenSet, passesStatus]);
  const statusSkipped = finalCompareRecords.filter((item) => !hiddenSet.has(item.code || item.key) && !passesStatus(item)).length;

  /*
   * Những gì bàn mapping đang nói, ở dạng bộ xuất hiểu được.
   *
   * Đây là chỗ canvas thôi chỉ để nhìn. Đồ thị của dự án được đọc lại, truy về
   * tận cột nguồn, rồi lấy giá trị đúng dòng của từng vật liệu. Dòng form nào
   * chưa ai nối thì không có mặt ở đây, để logic dựng sẵn vẫn chạy.
   */
  /*
   * Form mẫu, đọc một lần cho **bộ xuất**.
   *
   * Bảng đích trong đồ thị đã lưu là một bản chụp danh sách ô của form ngày nó
   * được dựng. Form mẫu 20 dòng đổi sang bản 45 dòng, hay bản có thêm cột Mục
   * hợp đồng và Đánh giá, thì bản chụp ấy thiếu ô — và bộ xuất im lặng bỏ qua
   * đúng những ô vừa được thêm. Tab Mapping đã đọc lại form; bộ xuất phải đọc
   * cùng một thứ, nếu không hai bên lại nói khác nhau.
   */
  const [formLayout, setFormLayout] = useState(null);
  const formSource = activeProject?.sources?.form?.[0];
  const formSourceKey = `${activeProject?.id || ''}|${formSource?.storedName || ''}|${formSource?.name || ''}`;
  const needsFormLayout = !!formSource?.storedName
    && ['mapping', 'form', 'doublecheck'].includes(tab);
  /*
   * 1.3.12: đọc form **một lần cho mỗi bản form**, không đọc lại mỗi lần vào tab.
   *
   * Trước đây rời tab Form rồi quay lại là đọc lại file form, ra một `formLayout`
   * mới, kéo theo tính lại bàn mapping (1,2 s) và đánh giá (0,6 s) dù không có
   * gì đổi. Chữ ký gồm cả `savedSlotLayout(...).at` nên form đổi, bố cục ô vàng
   * đổi thì vẫn đọc lại như cũ.
   */
  const formLayoutAt = savedSlotLayout(activeProject)?.at || '';
  /* Chỉ định "ô này là trường nào" cũng là một phần chữ ký: đổi thì đọc lại form. */
  const slotFieldsStamp = JSON.stringify(config?.slotFields || {});
  const formSignature = `${formSourceKey}|${formLayoutAt}|${slotFieldsStamp}`;
  const loadedForm = useRef('');

  useEffect(() => { setFormLayout(null); loadedForm.current = ''; }, [formSourceKey]);

  useEffect(() => {
    let cancelled = false;
    if (!needsFormLayout) return undefined;
    if (loadedForm.current === formSignature) return undefined;
    /*
     * Form RFA PowerPoint: bố cục là các shape chữ trên slide, cùng bộ trường và
     * cùng đơn công thức (`slotRecipes`) với RFA Excel — tab Mapping / Form
     * dùng nguyên như form ô vàng.
     */
    if (activeProject?.id && formSource?.storedName && isPptxName(formSource.storedName)) {
      fetchFile(activeProject.id, 'form', formSource.storedName)
        .then((buffer) => readPptxSlotLayout(buffer, config?.slotFields || {}))
        .then((slots) => {
          if (cancelled) return;
          loadedForm.current = formSignature;
          setFormLayout({ meta: { id: fileKey('form', formSource.name), name: formSource.name }, layout: null, kind: 'slot', pptx: true, slots });
        })
        .catch(() => { if (!cancelled) { loadedForm.current = ''; setFormLayout(null); } });
      return () => { cancelled = true; };
    }
    if (!activeProject?.id || !formSource?.storedName || !isReadableWorkbook(formSource.storedName)) {
      setFormLayout(null);
      return undefined;
    }
    fetchFile(activeProject.id, 'form', formSource.storedName)
      .then((buffer) => readWorkbook(buffer, formSource.storedName))
      .then((book) => {
        if (cancelled) { releaseWorkbook(book); return; }
        /*
         * Ô nhận giá trị: ô vàng của form master → bố cục đã lưu của dự án, tìm
         * lại theo nhãn → suy từ nhãn. Form master bỏ màu vàng vẫn xuất được.
         */
        const slots = slotLayoutFor(book, savedSlotLayout(activeProject), config?.slotFields || {});
        loadedForm.current = formSignature;
        setFormLayout({
          meta: { id: fileKey('form', formSource.name), name: formSource.name },
          layout: readFormLayout(book),
          kind: isMatTableForm(book) ? 'mat' : slots && slots.slots.length >= 3 ? 'slot' : 'mat',
          slots,
        });
        releaseWorkbook(book);
      })
      .catch(() => { if (!cancelled) { loadedForm.current = ''; setFormLayout(null); } });
    return () => { cancelled = true; };
  }, [needsFormLayout, activeProject?.id, formSource?.storedName, formSource?.name, formSignature]);

  /* Đọc được ô vàng thì lưu bố cục theo nhãn — để bản form master sau bỏ màu vẫn tìm lại được. */
  useEffect(() => {
    const layout = formLayout?.slots;
    if (!activeProject || !layout || layout.source !== 'mau') return;
    const next = compactSlotLayout(layout, formSource?.name || '');
    const saved = savedSlotLayout(activeProject)?.slots || null;
    if (JSON.stringify(next.slots) === JSON.stringify(saved)) return;
    /* Lưu ở cấp dự án: bố cục thuộc form, không thuộc Tracking — nạp Tracking khác không làm mất nó. */
    patchProject(activeProject.id, { formSlotLayout: next });
  }, [formLayout, activeProject?.id]);

  /* Báo cáo của lần tính bàn mapping gần nhất: đơn có chỗ nào không áp được không. */
  const rulesReport = useRef(null);
  const computeCanvasValues = () => {
    if (!activeProject || !editedSheet || !records.length || !config?.mapping) return {};
    try {
      /* Đọc lại theo form hiện tại và đơn mapping — đúng thứ bàn mapping đang hiện (`exportGraphValues`). */
      const graph = exportGraphValues({
        canvas: config.canvas || null,
        rules: config.mappingRules || null,
        mapping: config.mapping,
        trackingName: activeProject.sources?.tracking?.[0]?.name || 'Tracking',
        workbook,
        sheet: editedSheet,
        formMeta: formLayout?.meta || null,
        formLayout: formLayout?.layout || null,
        records: finalCompareRecords,
      });
      rulesReport.current = graph.report || null;
      return graph.values;
    } catch {
      /* Đồ thị hỏng thì xuất theo logic cũ, không chặn cả lần xuất file. */
      return {};
    }
  };
  /*
   * 1.3.12: chờ bố cục form đọc xong rồi mới tính bàn mapping.
   *
   * Form nạp sau (đọc file khác, bất đồng bộ), nên trước đây mở tab Form là
   * tính một lần với `formLayout` rỗng, rồi form về lại tính lần nữa — mất đôi
   * công cho đúng một kết quả. Đường xuất file (`exportState.busy`) giữ nguyên
   * như cũ để không đổi hành vi của nút Xuất MAT.
   */
  const needsCanvasValues = ((tab === 'form' || tab === 'doublecheck') && !!formLayout) || exportState.busy;
  const canvasValues = useHeavyValue(
    needsCanvasValues,
    [
      config?.canvas,
      config?.mappingRules,
      config?.mapping,
      editedSheet,
      finalCompareRecords,
      activeProject?.sources?.tracking,
      formLayout,
      workbook,
    ],
    computeCanvasValues,
    EMPTY_GRAPH_VALUES,
  );
  const activeCanvasValues = comparisonMode === 'contract-proposal' ? canvasValues : EMPTY_GRAPH_VALUES;

  /*
   * Ảnh spec gốc ở dạng bộ xuất hiểu: mỗi mã một ảnh, đặt vào ô A20.
   */
  const specCropImages = useMemo(() => {
    const out = {};
    Object.entries(specCrops?.crops || {}).forEach(([code, crop]) => {
      out[code] = { name: `spec-goc-${code}.png`, ext: 'png', blob: crop.blob };
    });
    return out;
  }, [specCrops]);

  /*
   * Ảnh "Phương án theo hợp đồng" lúc xuất (1.2.7). Chưa mở tab Spec mà dự án
   * không có Spec riêng → cắt ngay từ Tracking (dòng của mã, vùng ITEMS → IMAGE
   * REFERENCE) thay vì để trống khung A20.
   */
  async function cropsForExport(list) {
    if (!specOn) return {};
    if (specCrops || (activeProject?.sources?.spec || []).some((f) => f.storedName)) return specCropImages;
    const file = (activeProject?.sources?.tracking || []).find((f) => f.storedName);
    const only = trackingSpecSpan(config);
    if (!file || !only) return specCropImages;
    try {
      const codes = [...new Set(list.flatMap((r) => (r.codeGroup?.length > 1 && !r.split ? r.codeGroup : [r.code])).filter(Boolean))];
      const buffer = await fetchFile(activeProject.id, 'tracking', file.storedName);
      const result = await scanSpecSources([{ name: file.storedName, label: file.name, buffer, only }], { codes });
      setSpecCrops((prev) => { if (prev) releaseCrops(prev); return result; });
      const out = {};
      Object.entries(result.crops || {}).forEach(([code, crop]) => { out[code] = { name: `spec-goc-${code}.png`, ext: 'png', blob: crop.blob }; });
      return out;
    } catch {
      return specCropImages;
    }
  }

  /* Ô Form đang giữ một file không phải form mẫu (vd. Tracking nạp nhầm). */
  const formProblem = !!formSource && !!formLayout && formLayout.kind !== 'slot' && !formLayout.layout;
  const previousForm = (activeProject?.formHistory || []).find((file) => file.storedName && file.storedName !== formSource?.storedName) || null;
  function restorePreviousForm() {
    if (!previousForm) return;
    patchProject(activeProject.id, {
      sources: { ...activeProject.sources, form: [previousForm] },
      formHistory: [formSource, ...(activeProject.formHistory || []).filter((file) => file.storedName !== previousForm.storedName)].filter(Boolean).slice(0, 3),
    });
    setNotice(`Đã dùng lại form ${previousForm.name}.`);
  }

  /* Form ô vàng (RFA): mã → hàng spec gốc, để đối chiếu chữ với Tracking. */
  const isSlotForm = formLayout?.kind === 'slot' && !!formLayout?.slots;
  /*
   * Mẫu SPEC cũng ra bố cục slot, nhưng **không xuất bằng đường RFA**: RFA là
   * mỗi mã một sheet rời, còn SPEC là mỗi nhóm một sheet và mỗi vật liệu một
   * khối trong sheet ấy. Bấm nhầm là ra file đúng kiểu sai — nên nút chỉ thẳng
   * sang chặng Đổ SPEC.
   */
  const isSpecForm = isSlotForm && formLayout?.slots?.source === 'spec';
  const formLayoutPending = needsFormLayout && !!formSource?.storedName && !formLayout;
  /*
   * So sánh với Spec gốc là một **lựa chọn** của dự án (user 23/11).
   *
   * Tắt: bỏ hẳn bước này — không cắt spec, không đối chiếu, không cảnh báo, không
   * đặt ảnh hàng spec vào A20, ô đề bài theo Tracking. Bật: cắt và đối chiếu; ô
   * lệch chỉ **đổi màu để cảnh báo**, chữ không bị sửa (form ô vàng). Mặc định giữ
   * đúng hành vi cũ của từng loại form: form MAT vẫn bật như trước, form ô vàng
   * chỉ bật khi dự án có nạp spec — để không lặng lẽ đổi một dự án đang chạy.
   */
  const coSpecNap = (activeProject?.sources?.spec || []).some((f) => f.storedName);
  const specOn = config?.specCompare ?? (!isSlotForm || coSpecNap);
  const specByCode = useMemo(() => (specOn ? specRowsByCode(specCrops) : {}), [specCrops, specOn]);

  /*
   * Đánh giá theo từng dòng MAT (quyết định user 19/09).
   *
   * Mẫu câu là của người dùng, dùng chung mọi dự án (kho `eval-templates`);
   * xác nhận là của dự án (`rowEvaluations[mã][dòng]`), gắn với nội dung hai
   * bên lúc xác nhận — Tracking đổi thì xác nhận hết hiệu lực và dòng hiện lại.
   * Màn hình và bộ xuất cùng gọi `evaluateAll` / `resolveRow`.
   */
  const [evalSaved, setEvalSaved] = useState([]);
  useEffect(() => {
    loadStore('eval-templates').then((store) => setEvalSaved(store?.data?.templates || []));
  }, []);
  const evalTemplates = useMemo(() => mergeTemplates(evalSaved), [evalSaved]);
  const saveEvalTemplates = (list) => {
    setEvalSaved(list);
    saveStore('eval-templates', { templates: list });
    setNotice(`Đã lưu ${list.length} mẫu câu đánh giá — dùng chung cho mọi dự án.`);
  };
  const evalMode = activeProject?.evalMode || 'row';
  const rowDecisions = activeProject?.rowEvaluations || EMPTY_MAP;
  const matRows = useMemo(() => {
    const keys = new Set((formLayout?.layout?.items || []).map((item) => item.formRow?.key || item.formRow).filter(Boolean));
    return keys.size ? MAT_ROWS.filter((row) => keys.has(row.key)) : MAT_ROWS;
  }, [formLayout]);
  /* Cùng lý do với `needsCanvasValues`: đánh giá một lần, khi đã có đủ bàn mapping. */
  const needsRowEvaluation = tab === 'form' && status === 'ready' && !isSlotForm && !!formLayout;
  const evalItems = useHeavyValue(
    needsRowEvaluation && evalMode === 'row',
    [
      exportRecords, matRows, evalTemplates, rowDecisions, specTexts, specByCode,
      activeProject?.specFields, activeProject?.formEdits, activeCanvasValues, activeProject?.evaluations,
    ],
    () => evaluateAll(exportRecords, matRows, {
      templates: evalTemplates,
      decisions: rowDecisions,
      specTexts,
      specFields: activeProject?.specFields || EMPTY_MAP,
      specRows: specByCode,
      formEdits: activeProject?.formEdits || EMPTY_MAP,
      graphValues: activeCanvasValues,
      evaluations: activeProject?.evaluations || EMPTY_MAP,
    }),
    EMPTY_LIST,
  );
  const evalLookup = useMemo(() => new Map(evalItems.map((item) => [`${item.record.key}|${item.row.key}`, item.result])), [evalItems]);
  const decideRows = (list) => {
    const next = { ...rowDecisions };
    list.forEach(({ key, rowKey, decision }) => {
      const forKey = { ...(next[key] || {}) };
      if (decision) forKey[rowKey] = decision;
      else delete forKey[rowKey];
      if (Object.keys(forKey).length) next[key] = forKey;
      else delete next[key];
    });
    patchProject(activeProject.id, { rowEvaluations: next });
    const confirmed = list.filter((item) => item.decision).length;
    setNotice(confirmed ? `Đã xác nhận ${confirmed} dòng đánh giá.` : `Đã bỏ xác nhận ${list.length} dòng.`);
  };
  const rowEvaluation = evalMode === 'row' ? { mode: 'row', templates: evalTemplates, decisions: rowDecisions } : null;
  /*
   * Bàn mapping xem trước bằng **đúng hàm bộ xuất** (`cellsForRow`, 1.3.46):
   * cùng spec, cùng câu đánh giá, cùng ô tô cam giữ theo mẫu — để chữ trên bàn
   * là chữ trong file.
   */
  /*
   * Tri thức nền từ Ti-Vi / Ti-Note (user 05/12). Chỉ hỏi, chỉ gợi ý. Từ 2.0.01
   * gửi đủ dòng chi tiết kể cả thương hiệu / nhà cung cấp (xem `knowledgeAdvice.js`).
   * Ti-Vi tắt thì bàn mapping chạy như cũ.
   */
  const [knowledge, setKnowledge] = useState(null);
  const [knowledgeTick, setKnowledgeTick] = useState(0);
  useEffect(() => {
    if (!finalCompareRecords.length) { setKnowledge(null); return undefined; }
    let huy = false;
    const hen = setTimeout(() => {
      loadKnowledge(finalCompareRecords).then((kn) => { if (!huy) setKnowledge(kn); }).catch(() => {});
    }, 700);
    return () => { huy = true; clearTimeout(hen); };
  }, [finalCompareRecords, knowledgeTick]);
  const reloadKnowledge = () => { forgetKnowledge(); setKnowledgeTick((n) => n + 1); };
  /*
   * Đồng bộ tự động (2.0.01, user 05/12: "luôn được đồng bộ tự động mỗi khi có
   * kiến thức mới"). Cứ 20 giây hỏi dấu phiên bản tri thức của Ti-Vi: Ti-Vi vừa
   * bật lên, hoặc vừa nạp bản tri thức mới từ Ti-Note → tự hỏi lại. Chỉ đọc.
   */
  const knowledgeRef = useRef(null);
  knowledgeRef.current = knowledge;
  useEffect(() => {
    if (!finalCompareRecords.length) return undefined;
    let huy = false;
    const soi = async () => {
      const rev = await knowledgeRevision();
      const dang = knowledgeRef.current;
      if (huy || !rev || !dang) return;
      if (dang.status !== 'ok' || dang.meta?.revision !== rev) { forgetKnowledge(); setKnowledgeTick((n) => n + 1); }
    };
    const nhip = setInterval(soi, 20000);
    return () => { huy = true; clearInterval(nhip); };
  }, [finalCompareRecords]);

  const boardPreview = useMemo(() => ({
    specTexts,
    specFields: activeProject?.specFields || EMPTY_MAP,
    specRows: specByCode,
    rowEvaluation,
    evaluations: activeProject?.evaluations || EMPTY_MAP,
    items: formLayout?.layout?.items || EMPTY_LIST,
    /* Chữ trong vùng spec gốc của từng mã — chỉ cho Gợi ý từ Spec, không vào ô nào. */
    specPlain: specOn ? Object.fromEntries(Object.entries(specCrops?.crops || {}).map(([code, crop]) => [code, crop?.text || ''])) : EMPTY_MAP,
    /* Mã có chữ spec đọc bằng OCR (2.0.01) — gợi ý từ chữ ấy không lên Cần xem. */
    specPlainOcr: specOn ? Object.fromEntries(Object.entries(specCrops?.crops || {}).filter(([, crop]) => crop?.ocr).map(([code]) => [code, true])) : EMPTY_MAP,
    /* Tri thức Ti-Vi — chỉ cho gợi ý, không vào ô nào. */
    knowledge,
    reloadKnowledge,
  }), [specTexts, activeProject?.specFields, specByCode, evalMode, evalTemplates, rowDecisions, activeProject?.evaluations, formLayout, specCrops, specOn, knowledge]); // eslint-disable-line react-hooks/exhaustive-deps

  /*
   * Fetch the spec sheets filed against materials, as bytes, for the export.
   *
   * The original file goes in untouched — no re-encoding, no downscaling — so
   * the dossier carries the supplier's sheet at the resolution they issued it.
   */
  async function loadSpecImages() {
    const out = {};
    const take = async (key, file) => {
      if (!file || out[key]) return;
      try {
        const buffer = await fetchFile(activeProject.id, 'spec', file);
        const ext = (file.split('.').pop() || 'png').toLowerCase();
        out[key] = [{ name: file, ext, blob: new Blob([buffer]) }];
      } catch {
        // A missing file shows up in the picture count rather than crashing.
      }
    };

    // Filed by hand first: an explicit choice outranks a name match.
    for (const [key, entry] of Object.entries(activeProject.specImages || {})) {
      await take(key, entry?.file);
    }
    // Then every spec image whose name points at a material.
    for (const file of specFilesByMaterial()) await take(file.key, file.storedName);
    return out;
  }

  /*
   * Spec images matched to materials by name.
   *
   * The name that counts is the one shown in Input, which the user can edit —
   * so correcting a name there re-points the picture without touching the file
   * on disk. The stored file name is the fallback.
   */
  function specFilesByMaterial() {
    const out = [];
    const taken = new Set();
    (activeProject.sources.spec || []).filter(isImageFile).forEach((file) => {
      const stored = file.storedName || file.name;
      const owner = materialForFileName(file.displayName || stored, records)
        || materialForFileName(stored, records);
      if (!owner || taken.has(owner.key)) return;
      taken.add(owner.key);
      out.push({ key: owner.key, code: owner.code, storedName: stored });
    });
    return out;
  }

  /*
   * Export every material into the project's own uploaded MAT form: one sheet
   * per material code, filled from the same records the Form tab shows.
   */
  /*
   * Bố cục ô nhận giá trị **ngay lúc xuất**. Form master đọc xong thì dùng kết
   * quả sẵn có; chưa xong (bấm xuất ngay khi mở tab) thì đọc luôn file vừa tải —
   * trước đây trường hợp này đi nhầm sang bộ xuất MAT và báo thiếu cột REQUIREMENTS.
   */
  /* Người dùng chỉ định "ô này là trường nào" — ghi theo nhãn in trên form, không theo địa chỉ ô. */
  function setSlotField(labelKey, fieldKey) {
    if (!labelKey) return;
    const next = { ...(config?.slotFields || {}) };
    if (fieldKey === null) delete next[labelKey];
    else next[labelKey] = fieldKey;
    updateConfig({ slotFields: next });
  }

  async function slotLayoutNow(template) {
    if (formLayout) return isSlotForm ? formLayout.slots : null;
    if (isPptxName(formSource?.storedName)) return readPptxSlotLayout(template.slice(0), config?.slotFields || {});
    const book = await readWorkbook(template.slice(0), formSource?.storedName || 'form.xlsx');
    try {
      if (isMatTableForm(book)) return null;
      const slots = slotLayoutFor(book, savedSlotLayout(activeProject), config?.slotFields || {});
      return slots && slots.slots.length >= 3 ? slots : null;
    } finally {
      releaseWorkbook(book);
    }
  }

  async function buildExportBuffer() {
    const formFile = activeProject.sources.form?.[0];
    if (!formFile?.storedName || !exportRecords.length) return null;
    /* Double check so file Excel; form PowerPoint không có bản Excel để so. */
    if (isPptxName(formFile.storedName)) return null;
    const template = await fetchFile(activeProject.id, 'form', formFile.storedName);
    const slotLayout = await slotLayoutNow(template);
    if (slotLayout) {
      const slot = await buildSlotWorkbook(template, {
        records: exportRecords, layout: slotLayout, recipes: config?.slotRecipes || {}, specByCode,
      });
      return slot.blob.arrayBuffer();
    }
    const result = await buildMatWorkbook(template, {
      records: exportRecords,
      specTexts,
      evaluations: activeProject.evaluations || {},
      specFields: activeProject.specFields || {},
      specRows: specByCode,
      specImages: await loadSpecImages(),
      formEdits: activeProject.formEdits || {},
      graphValues: comparisonMode === 'contract-proposal' ? computeCanvasValues() : EMPTY_GRAPH_VALUES,
      specCrops: await cropsForExport(exportRecords),
      rowEvaluation,
    });
    return result.blob.arrayBuffer();
  }

  /*
   * Xuất luôn đọc **trạng thái mới nhất** (1.3.1, user 19/09).
   *
   * Đang gõ trong một ô Tracking rồi bấm thẳng "Xuất Form MAT": bản sửa chỉ
   * được ghi lúc ô mất focus — tức *trong* cú bấm ấy — nên hàm xuất của lần
   * render trước chạy với dữ liệu cũ; bấm lần hai mới đúng. Giờ nút xuất nhả
   * focus (ô đang gõ tự lưu), chờ React vẽ lại, rồi gọi hàm xuất của lần render
   * mới qua ref.
   */
  const exportRef = useRef(null);
  const bufferRef = useRef(null);
  exportRef.current = exportMatForm;
  bufferRef.current = buildExportBuffer;
  function withFreshState(run) {
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur?.();
    /* Chốt mọi thao tác còn chờ lưu (bàn mapping đợi 0,4 giây sau thao tác cuối). */
    window.dispatchEvent(new Event('timat:flush'));
    return new Promise((resolve) => {
      /* Hai nhịp setTimeout (không dùng requestAnimationFrame — bị hãm khi cửa sổ ẩn). */
      setTimeout(() => setTimeout(() => resolve(run()), 0), 40);
    });
  }

  async function exportMatForm() {
    const formFile = activeProject.sources.form?.[0];
    if (!formFile?.storedName) {
      setExportState({ busy: false, message: 'Form chưa được lưu trên server. Nạp lại Form ở Input trước.' });
      return;
    }
    if (!exportRecords.length) {
      setExportState({
        busy: false,
        message: records.length
          ? statusSkipped
            ? `Không mã nào thuộc trạng thái đã chọn (${statusSkipped} mã bị lọc). Chỉnh ở tab Form → Trạng thái xuất.`
            : `Cả ${records.length} vật liệu đang tắt. Bật lại ở tab Form trước khi xuất.`
          : 'Chưa có vật liệu nào để xuất.',
      });
      return;
    }

    setExportState({ busy: true, message: `Đang dựng ${exportRecords.length} sheet...` });
    try {
      const template = await fetchFile(activeProject.id, 'form', formFile.storedName);
      const slotLayout = await slotLayoutNow(template);
      if (slotLayout && isPptxName(formFile.storedName)) {
        const result = await buildSlotPptx(template, {
          records: exportRecords,
          layout: slotLayout,
          recipes: config?.slotRecipes || {},
          specByCode,
          onProgress: (done, total) => setExportState({ busy: true, message: `Đang dựng slide ${done}/${total}...` }),
        });
        const name = `${activeProject.name.replace(/[\/:*?"<>|]/g, '-')} - RFA.pptx`;
        downloadBlob(name, result.blob);
        const shrunk = Object.values(result.tally).reduce((a, t) => a + t.thuChu, 0);
        const unknown = slotLayout.slots.filter((s) => !s.field && !s.chosen).map((s) => s.cell);
        setExportState({
          busy: false,
          message: `Đã xuất ${name}: ${result.slideCount} slide, mỗi mã một slide theo form PowerPoint (master giữ nguyên).`
            + ` ${shrunk} ô thu nhỏ chữ cho vừa khung, không ô nào đẩy sang trang mới.`
            + `${result.overflow.length ? ` ⚠ ${result.overflow.length} ô vẫn dài hơn khung ở cỡ chữ nhỏ nhất: ${result.overflow.slice(0, 4).map((o) => `${o.code} · ${o.title}`).join('; ')} — rút gọn nội dung hoặc nới shape trên form.` : ''}`
            + ` ${result.warnings.length} ô cảnh báo (chữ đỏ đậm) trên ${result.warnSlides} slide.`
            + `${unknown.length ? ` ${unknown.length} shape chưa biết là trường nào (${unknown.join(', ')}) — để trống; chỉ định ở tab Mapping.` : ''}`
            + `${skippedRecords - statusSkipped > 0 ? ` Bỏ qua ${skippedRecords - statusSkipped} mã đang tắt.` : ''}`
            + `${statusSkipped > 0 ? ` Chỉ xuất trạng thái đã chọn — bỏ qua ${statusSkipped} mã.` : ''}`,
        });
        return;
      }
      if (slotLayout) {
        const result = await buildSlotWorkbook(template, {
          records: exportRecords,
          layout: slotLayout,
          recipes: config?.slotRecipes || {},
          specByCode,
          onProgress: (done, total) => setExportState({ busy: true, message: `Đang dựng sheet ${done}/${total}...` }),
        });
        const name = `${activeProject.name.replace(/[\/:*?"<>|]/g, '-')} - RFA.xlsx`;
        downloadBlob(name, result.blob);
        const byCell = Object.entries(result.tally)
          .filter(([, t]) => t.canhbao)
          .map(([cell, t]) => `${cell} ${t.canhbao}`)
          .join(', ');
        setExportState({
          busy: false,
          message: `Đã xuất ${name}: ${result.sheetCount} sheet, mỗi mã một sheet theo form master.`
            + `${result.problems?.length ? ` ⚠ Tự kiểm thấy ${result.problems.length} điểm có thể làm Excel báo sửa file: ${result.problems.slice(0, 3).join('; ')}.` : ''}`
            + `${slotLayout.source === 'suy' ? ` Form master không còn ô tô vàng: ${slotLayout.slots.length} ô nhận giá trị được suy từ nhãn — kiểm lại ở bàn nối.` : ''}`
            + `${slotLayout.source === 'da-luu' ? ` Form master không còn ô tô vàng: ${slotLayout.slots.length} ô tìm lại theo bố cục đã lưu${slotLayout.missing?.length ? `, ${slotLayout.missing.length} ô không thấy nhãn` : ''}.` : ''}`
            + ` ${result.warnings.length} ô cảnh báo (chữ đỏ đậm) trên ${result.warnSheets} sheet${byCell ? ` — ${byCell}` : ''}.`
            + `${skippedRecords - statusSkipped > 0 ? ` Bỏ qua ${skippedRecords - statusSkipped} mã đang tắt.` : ''}`
            + `${statusSkipped > 0 ? ` Chỉ xuất trạng thái đã chọn — bỏ qua ${statusSkipped} mã.` : ''}`
            + ' Ô người đệ trình tự điền (số hồ sơ, ngày đệ trình…) giữ nguyên như form master.'
            + `${!specOn ? ' Không đối chiếu spec gốc (đã tắt ở tab Spec gốc).' : specCrops ? '' : ' Chưa đọc spec gốc nên chưa đối chiếu với spec.'}`,
        });
        return;
      }
      const specImageBlobs = await loadSpecImages();
      const result = await buildMatWorkbook(template, {
        records: exportRecords,
        specTexts,
        evaluations: activeProject.evaluations || {},
        specFields: activeProject.specFields || {},
        specRows: specByCode,
        specImages: specImageBlobs,
        formEdits: activeProject.formEdits || {},
        graphValues: comparisonMode === 'contract-proposal' ? computeCanvasValues() : EMPTY_GRAPH_VALUES,
        specCrops: await cropsForExport(exportRecords),
        rowEvaluation,
        onProgress: (done, total) => setExportState({ busy: true, message: `Đang dựng sheet ${done}/${total}...` }),
      });
      const name = `${activeProject.name.replace(/[\/:*?"<>|]/g, '-')} - MAT.xlsx`;
      downloadBlob(name, result.blob);
      const unmatched = result.itemRows - result.matchedItems;
      /*
       * The comparison block is only worth reporting when the form has one.
       * An empty pane is named, not hidden: it means a source is missing.
       */
      const ev = result.evaluation;
      const evalNote = ev
        ? ` Đánh giá theo dòng: ${ev.comply} dòng Tuân thủ (trùng khớp), ${ev.confirmed} dòng đã xác nhận, ${ev.na} dòng N/A${ev.warnCells ? `; ${ev.warnCells} ô chưa xác nhận in chữ đỏ đậm trên ${ev.warnSheets} sheet` : ''}.`
        : '';
      /*
       * 1.3.15: đơn mapping có chỗ không áp được thì **nói ra ngay trong thông
       * báo xuất**. Im lặng ở đây là thứ đã làm chỉnh đơn ba lần mà file xuất
       * không đổi một chữ.
       */
      const report = rulesReport.current;
      const ruleNote = report && report.mode === 'cot'
        ? ` ⚠ Bàn mapping đang nối thẳng từ cột (không qua bảng vai trò): ${report.applied} chỉnh của đơn áp được`
          + `${report.unapplied.length ? `, ${report.unapplied.length} chỉnh KHÔNG áp được — ${report.unapplied.slice(0, 2).map((item) => item.text).join('; ')}${report.unapplied.length > 2 ? '…' : ''}` : ''}`
          + `${report.bare.length ? `. ${report.bare.length} dây đang đổ nguyên ô, mở tab Mapping để áp quy tắc trích gợi ý.` : '.'}`
        : '';
      /* 1.3.13: nói rõ bao nhiêu ô đề bài vừa đọc theo Spec gốc thay vì theo Tracking. */
      /*
       * **Bàn mapping gánh bao nhiêu phần hồ sơ** (1.3.30, user 16/10: "tôi
       * không muốn việc tôi đang xây dựng là 1 bảng dựng sẵn").
       *
       * Logic dựng sẵn vẫn còn, và phải còn: dòng nào chưa ai nối mà bỏ nó là
       * hồ sơ trắng ô. Nhưng im lặng dùng nó thì không ai biết bàn mapping
       * đang thật sự làm được mấy phần. Con số này nói ra điều đó, và chỉ
       * đúng chỗ còn phải nối.
       */
      const nguon = result.cellSources;
      const tong = (bang) => (bang ? bang.tay + bang.ban + bang.spec + bang.dungSan : 0);
      const tongO = tong(nguon?.deBai) + tong(nguon?.deTrinh);
      const tuBan = (nguon?.deBai?.ban || 0) + (nguon?.deTrinh?.ban || 0);
      const tuDungSan = (nguon?.deBai?.dungSan || 0) + (nguon?.deTrinh?.dungSan || 0);
      const banNote = tongO
        ? ` Bàn mapping điền ${tuBan}/${tongO} ô${tuDungSan ? `, ${tuDungSan} ô còn theo logic dựng sẵn — nối thêm dây cho mấy dòng ấy nếu muốn mapping lo hết` : ' — toàn bộ hồ sơ chạy bằng mapping'}.`
        : '';
      const specNote = result.specSync?.cells
        ? ` Đề bài lấy theo Spec gốc ở ${result.specSync.cells} ô trên ${result.specSync.sheets} sheet — những ô ấy tô cam vì Spec ghi khác Tracking.`
        : '';
      const paneNote = result.comparisonPanes
        ? ` Khối so sánh: ${result.panePictures}/${result.comparisonPanes * result.sheetCount} khung có ảnh`
          + `${result.panePictures < result.comparisonPanes * result.sheetCount ? ' — số còn lại thiếu ảnh spec hoặc ảnh mẫu đã duyệt' : ''}.`
        : '';
      /* Lưới an toàn 1.3.4: Ti-MAT tự soi file vừa dựng, thấy gì nói nấy thay vì để Excel báo "file hỏng". */
      const healthNote = result.problems?.length
        ? ` ⚠ Tự kiểm thấy ${result.problems.length} điểm có thể làm Excel báo sửa file: ${result.problems.slice(0, 3).join('; ')}${result.problems.length > 3 ? '…' : ''}`
        : ' Tự kiểm cấu trúc file: không thấy vấn đề.';
      const pictureNote = result.templateHasMetadata
        ? ' — form mẫu đã có sẵn metadata riêng nên ảnh giữ kiểu nổi, không đặt trong ô'
        : result.inCellPictures
          ? `: ${result.inCellPictures} ảnh đặt trong ô (Place in Cell)${result.floatingPictures ? `, ${result.floatingPictures} ảnh nổi vì ô đó có nhiều hơn một ảnh` : ''}`
          : '';
      setExportState({
        busy: false,
        message: `Đã xuất ${name}: ${result.sheetCount} sheet, mỗi mã một sheet.${skippedRecords - statusSkipped > 0 ? ` Bỏ qua ${skippedRecords - statusSkipped} mã đang tắt: ${records.filter((r) => hiddenSet.has(r.code || r.key)).map((r) => r.code || r.key).join(', ')}.` : ''}${statusSkipped > 0 ? ` Bỏ qua ${statusSkipped} mã không thuộc trạng thái đã chọn.` : ''} Form có ${result.itemRows} dòng mục, điền được ${result.matchedItems}${unmatched > 0 ? `, ${unmatched} dòng chưa khớp quy tắc nào nên để trống` : ''}. Nhúng ${result.embeddedPictures} ảnh (${result.uniqueMedia} file gốc, giữ nguyên độ phân giải)${pictureNote}.${banNote}${specNote}${ruleNote}${paneNote}${evalNote}${healthNote}`,
      });
    } catch (error) {
      setExportState({ busy: false, message: `Không xuất được (form: ${formSource?.name || '—'}): ${error.message}` });
    }
  }

  /*
   * Đơn mapping — kho dùng chung giữa các dự án.
   *
   * Nằm ngoài `projects` có chủ ý: một đơn là tài sản của người dùng chứ không
   * của một dự án. Xoá dự án mà mất luôn cách map đã dựng cả tuần thì lần sau
   * không ai dám xoá dự án nào nữa.
   */
  const [presets, setPresets] = useState([]);
  useEffect(() => {
    /* `loadStore` gói dữ liệu trong `.data`; đọc thẳng `.presets` luôn ra rỗng. */
    loadStore('mapping-presets').then((store) => setPresets(store?.data?.presets || []));
  }, []);

  const writePresets = (next) => {
    setPresets(next);
    saveStore('mapping-presets', { presets: next });
  };

  useEffect(() => {
    loadStore('learning').then((store) => setLearning({ picks: store?.data?.picks || [], lines: store?.data?.lines || [] }));
  }, []);
  const writeLearning = (next) => {
    setLearning(next);
    saveStore('learning', { picks: next.picks, lines: next.lines });
  };
  /* Người dùng chỉ thẳng "dòng này là …": ghi một mẫu, không đổi gì khác. */
  const teachDetail = (kind, line) => {
    writeLearning(teachLine(learning, kind, line));
    setNotice(`Đã ghi mẫu: “${line}” là ${kindLabel(kind)}.${learnOn ? '' : ' Bật "Dùng mẫu đã học" để Ti-MAT dùng mẫu này khi nhận dòng.'}`);
  };
  const setLearnOn = (value) => updateConfig({ learnLines: !!value });
  /*
   * Xuất file = người dùng chấp nhận cách lấy đang dùng. Ghi lại để lần sau gặp
   * ô ấy chưa có cách lấy thì gợi ý (không tự áp).
   */
  const learnRef = useRef(null);
  learnRef.current = () => {
    if (!config) return;
    const nhan = new Map(sourceTokens(trackingColumns).map((t) => [t.key, t.label]));
    const ds = isSlotForm
      ? picksFromRecipes(config.slotRecipes || {}, (k) => nhan.get(k) || k)
      : picksFromCanvas(config.canvas);
    if (!ds.length) return;
    let next = learning;
    ds.forEach((p) => { next = recordPick(next, p); });
    writeLearning(next);
  };

  const mappingRules = config?.mappingRules || null;

  /*
   * Ghi một đơn mapping. `targetId` = **sửa đúng đơn ấy tại chỗ** (1.3.25, user 15/10).
   *
   * Trước đây chỉ có một lối: gõ tên rồi lưu. Chỉnh lại cách trình bày một chút
   * là phải gõ tên mới, nên mỗi lần sửa lại đẻ thêm một đơn; dự án cũ vẫn trỏ
   * về đơn cũ còn người dùng thì không biết đơn nào mới. Nay bấm "Cập nhật đơn"
   * là ghi đè đúng đơn đang dùng — giữ nguyên id, ngày tạo, mặc-định-cho-form và
   * số lần đã áp, nên mọi chỗ đang trỏ tới nó vẫn trỏ đúng.
   */
  const savePreset = (name, live = {}, targetId = null) => {
    const rulesToSave = live.rules || mappingRules;
    if (!rulesToSave) return;
    const graphToSave = live.graph || config?.canvas || null;
    const now = new Date().toISOString();
    const existing = targetId
      ? presets.find((item) => item.id === targetId)
      : presets.find((item) => item.name === name);
    const entry = {
      ...existing,
      id: existing?.id || `pr${Date.now()}`,
      name,
      rules: rulesToSave,
      graph: graphToSave,
      fromProject: activeProject?.name || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    writePresets(existing
      ? presets.map((item) => (item.id === entry.id ? entry : item))
      : [entry, ...presets]);
    updateConfig({ mappingRules: rulesToSave, ...(graphToSave ? { canvas: graphToSave } : {}), mappingPreset: name });
    const changes = (rulesToSave.added?.length || 0) + (rulesToSave.removed?.length || 0) + (rulesToSave.tuned?.length || 0);
    setNotice(existing
      ? `Đã cập nhật đơn “${name}” (${changes} thay đổi). Dự án nào đang theo đơn này sẽ dùng bản vừa ghi.`
      : `Đã lưu đơn mapping mới “${name}” (${changes} thay đổi). Dự án sau chọn Áp đơn là dùng lại được.`);
  };

  /*
   * Nhân bản một đơn: chỗ để thử một cách trình bày khác mà không động vào bản
   * đang chạy. Bản sao **không** mang theo "mặc định cho form" và số lần đã áp —
   * nó chưa từng được dùng, nói nó đã dùng 33 lần là nói sai.
   */
  const duplicatePreset = (preset) => {
    const base = `${preset.name} (bản sao)`;
    let name = base;
    let n = 2;
    while (presets.some((item) => item.name === name)) { name = `${base} ${n}`; n += 1; }
    const now = new Date().toISOString();
    const { defaultFor: _d, uses: _u, ...rest } = preset;
    writePresets([{ ...rest, id: `pr${Date.now()}`, name, createdAt: now, updatedAt: now }, ...presets]);
    setNotice(`Đã nhân bản thành đơn “${name}”. Sửa mapping rồi bấm Cập nhật đơn là ghi đè đúng bản sao này.`);
  };

  /*
   * Đơn mặc định theo **loại form** (1.3.0, user 19/09).
   *
   * Loại form = kiểu form + các dòng đầu mục nhận ra theo tiêu đề — không theo
   * tên file, nên form master lưu lại tên khác vẫn là cùng loại. Mỗi loại form
   * có một đơn mặc định riêng; dự án mới nạp form ấy mà chưa chỉnh mapping thì
   * tự áp đơn đó. Ti-MAT cũng đếm số lần mỗi đơn được áp cho từng loại form để
   * gợi ý khi chưa đặt mặc định. Đây là ghi nhớ lựa chọn, không phải học máy;
   * logic mặc định của Ti-MAT không bị đổi — đơn chỉ là phần chênh lệch ghi đè.
   */
  const formKey = useMemo(() => {
    const items = formLayout?.layout?.items || [];
    return items.length ? `${formLayout.kind}:${items.map((i) => i.formRow).join(',')}` : '';
  }, [formLayout]);
  const formLabel = formLayout?.meta?.name || '';

  const applyPreset = (preset, { auto = false } = {}) => {
    /*
     * Đồ thị của đơn được dựng trên **file Tracking của dự án cũ** (1.3.29).
     *
     * Áp nguyên si là ghim bàn mapping vào file ấy: node nguồn mang id
     * `tbl::tracking:master-tracking-v2.1.xlsx::Material Spec` trong khi dự án
     * đang đọc `261008_…_R0.xlsx` / "Material Spec (2)". Mọi dây thành dây mồ
     * côi — nhìn thì vẫn xanh, mà không ô nào của form nhận được chữ. Đo trên
     * 8443: qua `exportGraphValues` ra **0** giá trị. Nên trỏ lại ngay lúc áp.
     */
    let graph = preset.graph || null;
    if (graph?.nodes?.length && sheet) {
      const bound = rebindTrackingSources(graph.nodes, {
        trackingName: activeProject?.sources?.tracking?.[0]?.name || '',
        sheetName: sheet.name,
      });
      if (bound.changed) graph = { ...graph, nodes: bound.nodes, edges: rebindEdges(graph.edges || [], bound.moved) };
    }
    updateConfig({ mappingRules: preset.rules, ...(graph ? { canvas: graph } : {}), mappingPreset: preset.name });
    if (formKey) {
      writePresets(presets.map((item) => (item.id !== preset.id ? item : {
        ...item, uses: { ...(item.uses || {}), [formKey]: ((item.uses || {})[formKey] || 0) + 1 },
      })));
    }
    setNotice(auto
      ? `Đã tự áp đơn mặc định “${preset.name}” cho form ${formLabel || 'này'}. Muốn bỏ: bấm Về mặc định trên thanh Đơn mapping.`
      : `Đã áp đơn “${preset.name}” vào ${activeProject?.name || 'dự án'}.`);
  };

  /* Đổi tên đơn (1.3.3): giữ nguyên luật, mặc định, số lần áp; dự án đang theo tên cũ đổi theo. */
  const renamePreset = (preset, name) => {
    if (presets.some((item) => item.id !== preset.id && item.name === name)) {
      setNotice(`Đã có đơn tên “${name}”. Chọn tên khác.`);
      return;
    }
    writePresets(presets.map((item) => (item.id === preset.id ? { ...item, name, updatedAt: new Date().toISOString() } : item)));
    if (config?.mappingPreset === preset.name) updateConfig({ mappingPreset: name });
    setNotice(`Đã đổi tên đơn “${preset.name}” thành “${name}”.`);
  };

  const toggleDefaultPreset = (preset) => {
    if (!formKey) return;
    const on = !preset.defaultFor?.[formKey];
    writePresets(presets.map((item) => {
      const { [formKey]: _drop, ...rest } = item.defaultFor || {};
      return { ...item, defaultFor: item.id === preset.id && on ? { ...rest, [formKey]: formLabel || 'form' } : rest };
    }));
    setNotice(on
      ? `Đơn “${preset.name}” là mặc định cho form ${formLabel || 'này'}: dự án mới nạp form cùng loại sẽ tự áp đơn này.`
      : `Đã bỏ mặc định của đơn “${preset.name}”.`);
  };

  /* Dự án chưa từng chỉnh mapping + có đơn mặc định cho loại form này → tự áp một lần. */
  const autoApplied = useRef(new Set());
  useEffect(() => {
    if (!activeProject?.id || !config?.mapping || !formKey) return;
    if (config.mappingRules !== undefined || config.mappingPreset) return;
    if (autoApplied.current.has(activeProject.id)) return;
    const preset = presets.find((item) => item.rules && item.defaultFor?.[formKey]);
    if (!preset) return;
    autoApplied.current.add(activeProject.id);
    applyPreset(preset, { auto: true });
  }, [activeProject?.id, config?.mapping, config?.mappingRules, config?.mappingPreset, formKey, presets]);

  const dropPreset = (preset) => {
    writePresets(presets.filter((item) => item.id !== preset.id));
    setNotice(`Đã bỏ đơn “${preset.name}” khỏi danh sách.`);
  };

  /*
   * Đơn của form ô vàng: công thức theo **nghĩa của nhãn ô** (Loại/Code, Nhà
   * cung cấp…), nên áp sang dự án khác, Tracking khác, form master bản khác
   * vẫn trúng đúng ô — không phải nối lại từng file.
   */
  const saveSlotPreset = (name) => {
    const now = new Date().toISOString();
    const existing = presets.find((item) => item.name === name);
    const entry = {
      ...existing,
      id: existing?.id || `pr${Date.now()}`,
      name,
      slotRecipes: config?.slotRecipes || {},
      fromProject: activeProject?.name || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    writePresets(existing ? presets.map((item) => (item.id === entry.id ? entry : item)) : [entry, ...presets]);
    updateConfig({ slotPreset: name });
    setNotice(`Đã lưu đơn “${name}” (${Object.keys(entry.slotRecipes).length} ô chỉnh so với mặc định). Dự án sau chọn Áp đơn là dùng lại được.`);
  };

  const applySlotPreset = (preset) => {
    updateConfig({ slotRecipes: preset.slotRecipes || {}, slotPreset: preset.name });
    setNotice(`Đã áp đơn “${preset.name}” — công thức theo nhãn ô, không theo địa chỉ ô.`);
  };

  function updateConfig(patch) {
    if (!activeProject) return;
    /*
     * 1.2.7: không có "học máy" nào ở đây. Bản 1.2.6 chép đơn mapping sang
     * `learnedMapping` mà không nơi nào đọc lại, và báo "Học mapping… để gợi ý
     * lần sau" — nói quá sự thật. Thứ dùng lại được thật là **đơn mapping**
     * (`mappingRules`, lưu thành đơn để áp cho dự án khác). Ghi đúng tên ấy.
     */
    const withLearning = { ...patch };
    /*
     * Lịch sử được ghi trong chính `patchExtract` ở App — chỗ duy nhất có
     * `setProjects`, và là chỗ duy nhất thấy được cấu hình **trước** khi vá.
     * Ghi ở đây thì phải đọc `activeProject` của lần render này, đúng cái bẫy
     * đã sửa khi dựng `patchExtract`.
     */
    patchExtract(activeProject.id, withLearning);
  }

  /*
   * The whole spec sheet, filed against the material its file name names.
   *
   * The crop is a reading aid, not the evidence: what belongs in the dossier
   * is the sheet the supplier issued, entire and at its own resolution. So
   * updating a field also files the source image against the material whose
   * code the file name carries.
   */
  function saveSpecImage(fileName) {
    if (!activeProject || !fileName) return null;
    const owner = materialForFileName(fileName, records);
    if (!owner) return null;
    const all = { ...(activeProject.specImages || {}) };
    all[owner.key] = { file: fileName, updatedAt: new Date().toISOString() };
    patchProject(activeProject.id, { specImages: all });
    return owner;
  }

  /*
   * One cropped field of one material's spec sheet. Stored per field rather
   * than as one blob so the value carries where the reviewer pointed, and can
   * be re-checked against that exact crop later.
   */
  function saveSpecField(key, fieldKey, payload) {
    if (!activeProject) return;
    const all = { ...(activeProject.specFields || {}) };
    const forKey = { ...(all[key] || {}) };
    if (payload) forKey[fieldKey] = payload;
    else delete forKey[fieldKey];
    if (Object.keys(forKey).length) all[key] = forKey;
    else delete all[key];
    patchProject(activeProject.id, { specFields: all });
  }

  /*
   * The contractor's sentence for a material. Ti-MAT never writes this itself —
   * the delivered form quotes the contractor, so the words have to be theirs.
   */
  function saveEvaluation(key, text) {
    if (!activeProject) return;
    const next = { ...(activeProject.evaluations || {}) };
    if (String(text || '').trim()) next[key] = String(text).trim();
    else delete next[key];
    patchProject(activeProject.id, { evaluations: next });
  }

  function saveSpecText(key, payload, options = {}) {
    if (!activeProject) return;
    const nextSpecTexts = { ...specTexts, [key]: payload };
    let nextExtract = activeProject.extract || null;
    let specUndo = {
      at: new Date().toISOString(),
      label: key,
      specTexts: activeProject.specTexts || {},
      extract: activeProject.extract || null,
    };

    if (options.syncToTracking && config && sheet) {
      const record = records.find((item) => item.key === key);
      const proposalMapping = config.mapping?.proposal || {};
      const col = proposalMapping.details ?? Object.values(proposalMapping).find((value) => value !== undefined && value !== '');
      if (record && col !== undefined && col !== '') {
        const sheetName = sheet.name;
        const cellKey = `${record.sourceRow}:${Number(col)}`;
        const currentEdits = config.edits?.[sheetName] || {};
        const currentMeta = config.editMeta?.[sheetName] || {};
        nextExtract = {
          ...config,
          edits: {
            ...(config.edits || {}),
            [sheetName]: {
              ...currentEdits,
              [cellKey]: payload.text,
            },
          },
          editMeta: {
            ...(config.editMeta || {}),
            [sheetName]: {
              ...currentMeta,
              [cellKey]: {
                source: 'spec-confirmed',
                materialKey: key,
                file: payload.file,
                syncedAt: payload.updatedAt,
              },
            },
          },
          updatedAt: new Date().toISOString(),
        };
      }
    }

    patchProject(activeProject.id, { specTexts: nextSpecTexts, extract: nextExtract, specUndo });
  }

  /*
   * 1.3.13: **không** còn chép chữ spec vào cột đệ trình của Tracking.
   *
   * Đoạn này (từ thời spec còn là chữ OCR) tự ghi `specTexts[mã]` vào ô Chi
   * tiết bên **đệ trình**. Từ khi Spec gốc là **đề bài**, làm thế là để spec
   * đứng cả hai bên: đem so thì dòng nào cũng "trùng khớp", và cái trùng ấy là
   * spec tự làm chứng cho chính nó. Chữ spec nay đi vào ô đề bài lúc xuất
   * (`requirementOf`), không đụng gì tới bảng Tracking của người dùng.
   *
   * Dự án cũ đã lỡ có ô mang dấu `spec-confirmed` thì giữ nguyên — đó là chữ
   * người dùng đã thấy và chấp nhận; xoá hộ là sửa dữ liệu sau lưng họ.
   */

  function clearSpecText(key) {
    const next = { ...specTexts };
    delete next[key];
    patchProject(activeProject.id, { specTexts: next });
  }

  function undoLastSpecSync() {
    const snapshot = activeProject?.specUndo;
    if (!snapshot) return;
    patchProject(activeProject.id, {
      specTexts: snapshot.specTexts || {},
      extract: snapshot.extract || null,
      specUndo: null,
    });
  }

  function saveFormOverride(materialKey, rowKey, patch) {
    if (!activeProject || !materialKey || !rowKey) return;
    const current = activeProject.formEdits || {};
    const materialEdits = current[materialKey] || {};
    patchProject(activeProject.id, {
      formEdits: {
        ...current,
        [materialKey]: {
          ...materialEdits,
          [rowKey]: {
            ...(materialEdits[rowKey] || {}),
            ...patch,
            updatedAt: new Date().toISOString(),
          },
        },
      },
    });
  }

  /*
   * Gõ tay ở Bảng form (1.3.43): bỏ đúng một bên của một dòng, cho đúng một mã.
   * Các khoá khác của dòng (ảnh, ghi chú…) giữ nguyên.
   */
  function clearFormOverrideSide(materialKey, rowKey, sideKey) {
    if (!activeProject || !materialKey || !rowKey || !sideKey) return;
    const current = activeProject.formEdits || {};
    const materialEdits = { ...(current[materialKey] || {}) };
    const row = { ...(materialEdits[rowKey] || {}) };
    if (!Object.prototype.hasOwnProperty.call(row, sideKey)) return;
    delete row[sideKey];
    if (Object.keys(row).some((k) => k !== 'updatedAt')) materialEdits[rowKey] = row;
    else delete materialEdits[rowKey];
    const next = { ...current };
    if (Object.keys(materialEdits).length) next[materialKey] = materialEdits;
    else delete next[materialKey];
    patchProject(activeProject.id, { formEdits: next });
  }

  /* "Về mặc định cả mã": bỏ mọi chữ gõ tay của một mã ở bốn cột form. */
  function clearMaterialTyped(materialKey) {
    if (!activeProject || !materialKey) return;
    const current = activeProject.formEdits || {};
    const materialEdits = {};
    Object.entries(current[materialKey] || {}).forEach(([rowKey, row]) => {
      const con = { ...row };
      ['contractRef', 'requirement', 'answer', 'evaluation'].forEach((k) => { delete con[k]; });
      if (Object.keys(con).some((k) => k !== 'updatedAt')) materialEdits[rowKey] = con;
    });
    const next = { ...current };
    if (Object.keys(materialEdits).length) next[materialKey] = materialEdits;
    else delete next[materialKey];
    patchProject(activeProject.id, { formEdits: next });
  }

  function clearFormOverride(materialKey, rowKey) {
    if (!activeProject || !materialKey || !rowKey) return;
    const current = activeProject.formEdits || {};
    const materialEdits = { ...(current[materialKey] || {}) };
    delete materialEdits[rowKey];
    const next = { ...current };
    if (Object.keys(materialEdits).length) next[materialKey] = materialEdits;
    else delete next[materialKey];
    patchProject(activeProject.id, { formEdits: next });
  }

  if (!activeProject) {
    return <section className="board"><div className="empty-state"><p>Chưa chọn dự án.</p></div></section>;
  }

  /* Badges so the reviewer sees where work still is without opening each tab. */
  /*
   * Con số của tab Spec đếm theo việc **đang thật sự làm**.
   *
   * Trước đây nó đếm ảnh crop và văn bản OCR đã gán — hai thứ không còn tồn
   * tại từ khi tab này chuyển sang cắt hàng trong spec gốc. Một con số đo thứ
   * đã bỏ thì tệ hơn không có con số: nó vẫn trông như đang nói sự thật.
   */
  const specCodeCount = new Set(records.flatMap((r) => (r.codeGroup?.length > 1 && !r.split ? r.codeGroup : r.code ? [r.code] : []))).size;
  const specCropCount = Object.keys(specCrops?.crops || {}).length;
  const tabs = [
    ['tracking', 'Tracking', 'Đề bài và đệ trình', groupingErrors.length ? `${groupingErrors.length} cần xem` : records.length ? `${records.length}` : ''],
    ['mapping', 'Mapping', isSlotForm ? 'Nối trường Tracking vào ô vàng của form master' : 'Nối cột Tracking vào đúng ô của Form MAT',
      isSlotForm ? `${formLayout.slots.slots.length} ô` : countMapped(activeProject) ? `${countMapped(activeProject)}` : ''],
    ['spec', 'Spec gốc', isSlotForm ? 'Đếm cột, cắt hàng theo mã — đối chiếu với Tracking, không xuất' : 'Cắt hàng của mã trong spec gốc, đặt vào ô A20',
      !specOn ? 'bỏ qua' : specCrops ? `${specCropCount}/${specCodeCount}` : ''],
    ['form', 'Form', 'Đối chiếu, đánh giá và chọn sheet sẽ xuất',
      finalRecords.length ? `${exportRecords.length}/${finalRecords.length}` : ''],
    ['doublecheck', 'Double check', 'Đối chiếu bản xuất với một file MAT khác', ''],
  ];
  const flow = [
    {
      key: 'tracking',
      label: 'Tracking',
      icon: Table2,
      value: records.length ? `${records.length} vật liệu` : 'Chưa dựng dữ liệu',
      hint: trackingFile?.name || 'Nguồn đề bài yêu cầu',
      state: status === 'ready' && records.length ? 'ok' : status === 'loading' ? 'busy' : 'warn',
    },
    {
      key: 'mapping',
      label: 'Mapping',
      icon: Columns3,
      value: isSlotForm
        ? `${formLayout.slots.slots.filter((s) => { const r = recipeFor(s, config?.slotRecipes || {}); return r && r !== USER; }).length}/${formLayout.slots.slots.length} ô vàng đã nối`
        : countMapped(activeProject) ? `${countMapped(activeProject)} liên kết` : 'Chưa có mapping',
      hint: isSlotForm ? 'Nối trường Tracking vào ô vàng của form master' : 'Nối cột Tracking vào đúng ô của Form MAT',
      state: config?.mapping && records.length ? 'ok' : 'warn',
    },
    {
      key: 'spec',
      label: 'Spec gốc',
      icon: Images,
      value: !specOn ? 'Bỏ qua · không so sánh' : specCrops ? `${specCropCount}/${specCodeCount} mã đã cắt` : 'Chưa đọc spec gốc',
      hint: !specOn ? 'Bật ở tab Spec gốc nếu cần đối chiếu' : isSlotForm ? 'Đối chiếu với Tracking, lệch thì tô màu cảnh báo' : 'Cắt nguyên hàng của mã trong spec gốc, đặt vào ô A20',
      state: !specOn ? 'skip' : specCrops ? (specCropCount ? 'ok' : 'warn') : 'warn',
    },
    {
      key: 'form',
      label: 'Preview MAT',
      icon: FileText,
      value: finalRecords.length
        ? `${exportRecords.length}/${finalRecords.length} sheet sẽ xuất`
        : 'Chờ Tracking',
      hint: 'Đối chiếu từng dòng với đề bài, rồi xuất ra form mẫu',
      state: records.length ? 'ok' : 'warn',
    },
  ];

  return (
    <section className="board extract-board" data-fix-context="Trich loc va Mapping" data-fix-kind="module">
      <div className="board-heading">
        <div>
          <span className="eyebrow">Chặng 2</span>
          <h2>Trích lọc dữ liệu nền &amp; mapping</h2>
          <p>Đọc Tracking và Form của {activeProject.name}; nếu có Spec riêng thì ưu tiên, nếu không crop từ Tracking.</p>
        </div>
        <div className="heading-actions no-fix" data-fix-context="Trich loc - xuat form" data-fix-kind="export">
          {!isSlotForm && (
            <button
              className={crossRefOpen ? 'secondary-action active' : 'secondary-action'}
              type="button"
              onClick={() => setCrossRefOpen((current) => !current)}
              disabled={status !== 'ready'}
              title="Bảng trích lục: vật liệu nào đã có MAT đủ dữ liệu trong form"
            >
              <Columns3 size={15} /> Trích lục
            </button>
          )}
          <button
            className="primary-action"
            type="button"
            onClick={() => (isSpecForm ? setActiveModule('spec') : withFreshState(() => { learnRef.current?.(); return exportRef.current(); }))}
            disabled={exportState.busy || (!isSpecForm && status !== 'ready')}
            title={isSpecForm
              ? 'Mẫu SPEC đổ theo nhóm: mỗi nhóm một sheet, mỗi vật liệu một khối. Mở chặng Đổ SPEC.'
              : isSlotForm
                ? 'Xuất mỗi mã một sheet theo form master, ô vàng điền theo công thức, ô do dự chữ đỏ đậm'
                : 'Xuất toàn bộ vật liệu ra Form MAT đã nạp ở Input, mỗi mã một sheet'}
          >
            <FileDown size={16} /> {exportState.busy ? 'Đang xuất...' : isSpecForm ? 'Đổ hồ sơ SPEC' : isSlotForm ? 'Xuất Form RFA' : 'Xuất Form MAT'}
          </button>
          <button className="secondary-action" type="button" onClick={() => setActiveModule('input')}>Về Input</button>
        </div>
      </div>

      {exportState.message && <p className="export-status">{exportState.message}</p>}

      <div className="extract-flow no-fix" data-fix-context="Trich loc - luong truc quan" data-fix-kind="workflow">
        {flow.map((step, index) => {
          const Icon = step.icon;
          return (
            <React.Fragment key={step.key}>
              <button
                className={`extract-step ${tab === step.key ? 'active' : ''} ${step.state}`}
                type="button"
                onClick={() => setTab(step.key)}
                title={step.hint}
              >
                <span className="step-icon"><Icon size={16} /></span>
                <span className="step-copy">
                  <strong>{step.label}</strong>
                  <small>{step.hint}</small>
                </span>
                <span className="step-state">
                  {step.state === 'ok' && <CheckCircle2 size={13} />}
                  {step.value}
                </span>
              </button>
              {index < flow.length - 1 && <ArrowRight className="flow-arrow" size={16} />}
            </React.Fragment>
          );
        })}
      </div>

      {formProblem && (
        <div className="code-problem no-fix">
          <p>
            Ô Form đang giữ <b>{formSource?.name}</b> — không phải form mẫu: không có bảng REQUIREMENTS / CONTRACTOR PROPOSAL,
            cũng không có ô nhận giá trị. Vì vậy không xuất được, và bàn mapping không có dòng đích để nối.
            {previousForm ? '' : ' Nạp lại form MAT ở Input.'}
          </p>
          {previousForm && (
            <button type="button" className="primary-action" onClick={restorePreviousForm}>
              Dùng lại form trước: {previousForm.name}
            </button>
          )}
          <button type="button" className="secondary-action" onClick={() => setActiveModule('input')}>Về Input</button>
        </div>
      )}
      {codeProblem && (
        <div className="code-problem no-fix">
          <p>
            Cột mã đang lấy là <b>{codeProblem.currentLabel || '(chưa gán)'}</b> — {codeProblem.numberShare}% ô là số,
            không phải mã vật liệu. Cột <b>{codeProblem.betterLabel}</b> có {codeProblem.codeShare}% ô là mã. Cấu hình
            đã lưu chưa bị sửa; bấm để Ti-MAT nhận lại vùng và cột theo tiêu đề + nội dung.
          </p>
          <button type="button" className="primary-action" onClick={relearnTracking}>Nhận lại theo tiêu đề</button>
        </div>
      )}

      {groupingErrors.length > 0 && tab !== 'tracking' && (
        <div className="code-problem no-fix">
          <p>
            Phân nhóm cột đang lệch ở <b>{groupingErrors.length} chỗ</b>: {groupingErrors[0].text}
            {groupingErrors.length > 1 ? ` (+${groupingErrors.length - 1} chỗ nữa)` : ''} Mapping dựng trên bảng đọc
            sai từ gốc thì sửa dây cũng không cứu được.
          </p>
          <button type="button" className="primary-action" onClick={() => setTab('tracking')}>Mở phân nhóm cột</button>
        </div>
      )}

      <div className="segmented no-fix" data-fix-context="Trich loc - chon nguon" data-fix-kind="tabs">
        {tabs.map(([key, label, hint, badge]) => (
          <button
            key={key}
            className={tab === key ? 'segment active' : 'segment'}
            type="button"
            title={hint}
            onClick={() => setTab(key)}
          >
            {label}
            {badge && <em className="segment-badge">{badge}</em>}
          </button>
        ))}
      </div>

      {/* Form ô vàng không có bảng Trích lục: không để trống cột 340px bên phải cho nó. */}
      <div className={crossRefOpen && !isSlotForm ? 'stage-split with-crossref' : 'stage-split'}>
      <div className="stage-main">
      {tab === 'tracking' && (
        <>
          {status === 'loading' && <ExtractLoading />}
          {status === 'not-stored' && (
            <div className="empty-state">
              <p>
                Dự án này ghi nhận <strong>{trackingFile?.name}</strong> nhưng file chưa được lưu lên server —
                nó được nạp trước khi Ti-MAT biết lưu file thật.
              </p>
              <button className="primary-action" type="button" onClick={() => setActiveModule('input')}>
                Nạp lại nguồn ở Input <ArrowRight size={16} />
              </button>
            </div>
          )}
          {status === 'unsupported' && (
            <div className="empty-state">
              <p>
                Tracking đang là <strong>{trackingFile?.name}</strong>. Ti-MAT đọc được{' '}
                <code>.xlsx</code> <code>.xlsm</code> <code>.xltx</code> <code>.xltm</code>{' '}
                <code>.xls</code> <code>.xlsb</code> <code>.csv</code> <code>.tsv</code>; bộ đọc PDF thì chưa được xây.
              </p>
            </div>
          )}
          {status === 'error' && <div className="empty-state"><p>Không đọc được Tracking: {error}</p></div>}
          {status === 'ready' && !isRichWorkbook(storedName) && (
            <p className="notice-line">{workbookFormatNote(storedName, workbook)}</p>
          )}
          {status === 'ready' && sheet && config && (
            <TrackingStage
              workbook={workbook}
              sheet={editedSheet}
              config={config}
              updateConfig={updateConfig}
              setNotice={setNotice}
              records={records}
              selectedKey={selectedKey}
              onSelectKey={setSelectedKey}
              syncCells={syncCells}
              onDropSync={(row, col) => {
                /* Sửa tay ô đã đồng bộ → bỏ giá trị PMTK của riêng trường ấy, để lưới, Form và file xuất cùng một chữ. */
                const record = records.find((r) => r.sourceRow === row && !r.variantOf);
                const cols = config?.mapping?.proposal || {};
                const field = col === cols.details ? 'details' : col === cols.manufacturer ? 'manufacturer' : null;
                const patch = record && field ? rawSync?.values?.[record.code] : null;
                if (!patch || patch[field] === undefined) return;
                const { [field]: dropped, ...rest } = patch;
                patchProject(activeProject.id, {
                  pmtkSync: { ...rawSync, values: { ...rawSync.values, [record.code]: { ...rest, overridden: [...(patch.overridden || []), field] } } },
                });
              }}
              onUploadImage={uploadImage}
              onSetImages={setImagesFor}
              /*
               * Tra bản ghi **đã gộp ảnh chỉnh tay**, không phải bản gốc.
               *
               * Lưới đọc ảnh từ đây; đưa bản gốc vào thì thêm ảnh xong ô vẫn
               * hiện đúng số ảnh cũ, và người dùng tưởng thao tác không ăn.
               */
              recordAtRow={(rowIndex, line) => (line?.kind === 'variant'
                ? syncedRecords.find((r) => r.code === line.code)
                /* Dòng thật khớp theo dòng file; dòng gốc luôn đứng trước phương án của nó. */
                : syncedRecords.find((r) => r.sourceRow === rowIndex && !r.variantOf)) || null}
              extraRows={variantRows}
              imageColumns={imageColumns}
              recordsStamp={syncedRecords}
            />
          )}
          {status === 'ready' && records.length > 0 && (
            /*
             * Nút đồng bộ nằm ở Tracking vì đây là nơi dữ liệu đệ trình sống.
             * Nó đọc `records` gốc — bản chưa đồng bộ — để so ra đúng khác biệt
             * giữa file PMTK và những gì Tracking đang có.
             */
            <SyncPmtk
              project={activeProject}
              records={records}
              sync={rawSync}
              view={syncView}
              onView={setSyncView}
              onApply={(next) => patchProject(activeProject.id, { pmtkSync: next })}
              onClear={() => patchProject(activeProject.id, { pmtkSync: null })}
              trackingHeaders={trackingColumns.map((column) => column.label)}
              onTrackingRevision={(file) => startTrackingUpdate?.(activeProject, activeProject.sources.tracking[0], file)}
            />
          )}
          {/*
            * Bản Tracking mới chọn từ Syncs: cùng bảng xem trước như ở Input —
            * so tiêu đề, dòng, ô sửa tay — và chỉ upload khi bấm Áp.
            */}
          {trackingUpdate && trackingUpdate.projectId === activeProject.id && (
            <TrackingUpdate
              key={`${trackingUpdate.file.name}-${trackingUpdate.status}`}
              update={trackingUpdate}
              onApply={applyTrackingUpdate}
              onCancel={cancelTrackingUpdate}
              onReplace={replaceTrackingFromUpdate}
            />
          )}
        </>
      )}

      {tab === 'mapping' && (
        <>
          {status === 'loading' && <ExtractLoading />}
          {status === 'ready' && formLayoutPending && <ExtractLoading />}
          {status !== 'ready' && status !== 'loading' && (
            <div className="empty-state"><p>Cần đọc được Tracking trước khi kiểm soát Mapping.</p></div>
          )}
          {status === 'ready' && !formLayoutPending && editedSheet && config && isSpecForm && (
            /*
             * Mẫu SPEC nối ở chặng Đổ SPEC, không nối ở đây.
             *
             * Bàn ô vàng dưới đây được dựng cho form RFA: nhãn "Apply area", công
             * thức `{p.description}` — và **bộ đổ SPEC không đọc dây của nó**, nên
             * người dùng nối xong file vẫn y nguyên. Hai nơi nói về một việc thì
             * phải bỏ một nơi.
             */
            <div className="empty-state">
              <p>Mẫu SPEC được nối ở chặng <strong>Đổ SPEC</strong>: Excel A bên trái, mẫu bên phải, dây nào đổ file ấy.</p>
              <p><button className="primary-action" type="button" onClick={() => setActiveModule('spec')}>Mở bàn nối SPEC</button></p>
            </div>
          )}
          {status === 'ready' && !formLayoutPending && editedSheet && config && isSlotForm && !isSpecForm && (
            <SlotMapping
              layout={formLayout.slots}
              formName={formSource?.name || 'Form'}
              records={finalRecords}
              columns={trackingColumns}
              mapping={config.mapping || {}}
              splitCodes={!!config.splitCodes}
              onSplitCodes={(value) => updateConfig({ splitCodes: value })}
              recipes={config.slotRecipes || {}}
              onRecipes={(next) => updateConfig({ slotRecipes: next })}
              slotFields={config.slotFields || {}}
              onSlotField={setSlotField}
              specByCode={specByCode}
              specRead={!!specCrops}
              specOff={!specOn}
              presets={presets}
              appliedName={config.slotPreset || ''}
              onSavePreset={saveSlotPreset}
              onApplyPreset={applySlotPreset}
              onDeletePreset={dropPreset}
              selectedKey={selectedKey}
              onSelectKey={setSelectedKey}
              isExported={isExportedRecord}
              learning={learning}
              scorer={learnScorer}
              learnOn={learnOn}
              onLearnOn={setLearnOn}
              onTeach={teachDetail}
            />
          )}
          {status === 'ready' && !formLayoutPending && editedSheet && config && !isSlotForm && (
            /*
             * Tab Mapping là bàn mapping, không phải một bảng gán cột riêng.
             *
             * Nó nhận thẳng workbook đã đọc và sheet đã sửa ô, nên không có bản
             * dữ liệu thứ hai để lệch. Đồ thị cất trong `config.canvas` của dự
             * án, nên chuyển tab hay tải lại trang vẫn còn nguyên mối nối.
             */
            <>
              <MappingCanvas
                project={activeProject}
                workbook={workbook}
                sheet={editedSheet}
                mapping={config.mapping}
                graph={config.canvas}
                onGraphChange={(canvas) => updateConfig({ canvas })}
                rules={mappingRules}
                records={finalCompareRecords}
                onRulesChange={(next) => updateConfig({ mappingRules: next })}
                onDamage={(lost) => setNotice(
                  `Bàn mapping vừa bỏ ${lost} mối nối cùng lúc và đã đồng bộ vào bản xuất. `
                  + 'Nếu đây là thao tác nhầm, bấm Hoàn tác trên banner Mapping.',
                )}
                presets={presets.filter((item) => item.rules)}
                appliedName={config.mappingPreset || ''}
                onSavePreset={savePreset}
                onApplyPreset={applyPreset}
                onDeletePreset={dropPreset}
                formKey={formKey}
                formLabel={formLabel}
                onToggleDefault={toggleDefaultPreset}
                onRenamePreset={renamePreset}
                onDuplicatePreset={duplicatePreset}
                onNotice={setNotice}
                isExported={isExportedRecord}
                learning={learning}
                scorer={learnScorer}
                learnOn={learnOn}
                onLearnOn={setLearnOn}
                onTeach={teachDetail}
                formEdits={activeProject.formEdits || {}}
                onSaveEdit={saveFormOverride}
                onClearEdit={clearFormOverrideSide}
                onClearMaterial={clearMaterialTyped}
                preview={boardPreview}
                specReview={activeProject.specReview || EMPTY_MAP}
                onSpecReview={(id, state) => {
                  /* Chỉ ghi trạng thái đã xem / bỏ qua của gợi ý — không đụng Tracking, form hay ô nào. */
                  const next = { ...(activeProject.specReview || {}) };
                  if (state) next[id] = state; else delete next[id];
                  patchProject(activeProject.id, { specReview: next });
                }}
              />
              {/*
                * Trường tự thêm không nằm trong đồ thị: nó sửa `customFields`,
                * thứ mà bộ dựng bản ghi và bộ xuất file đọc. Bỏ nó khi đổi tab
                * sang canvas là lặng lẽ lấy mất một khả năng đang dùng được.
                */}
              <CustomFields
                columns={trackingColumns}
                customFields={config.customFields || []}
                customMapping={config.customMapping || {}}
                updateConfig={updateConfig}
              />
            </>
          )}
        </>
      )}

      {tab === 'spec' && (
        /*
         * Spec gốc thay cho OCR crop tay.
         *
         * OCR đọc spec ra chữ, mà chữ thì Tracking đã có. Thứ Tracking không có
         * là những gì người ta viết thêm lên bản spec trong lúc triển khai —
         * gạch đỏ, "Đã đổi", vùng bôi vàng, dấu Update. Cắt nguyên hàng của mã
         * giữ được tất cả, và đó mới là thứ để đối chiếu.
         */
        <>
        <SpecCompareSwitch
          on={specOn}
          slotForm={isSlotForm}
          onChange={(on) => updateConfig({ specCompare: on })}
        />
        {specOn && (
        <SpecSource
          project={activeProject}
          records={syncedCompareRecords}
          crops={specCrops}
          onCrops={(result) => {
            setSpecCrops((prev) => { if (prev) releaseCrops(prev); return result; });
          }}
          onJumpToInput={() => setActiveModule('input')}
          slotForm={isSlotForm}
        />
        )}
        </>
      )}

      {tab === 'doublecheck' && (
        <DoubleCheckStage buildExport={() => withFreshState(() => bufferRef.current())} exportBusy={exportState.busy} />
      )}

      {tab === 'form' && status === 'ready' && (
        <ExportStatus
          columns={trackingColumns}
          records={finalRecords}
          column={statusColumn}
          guessed={statusGuess}
          value={exportStatus}
          onChange={(next) => updateConfig({ exportStatus: next })}
          exportCount={exportRecords.length}
          hiddenCount={finalRecords.filter((item) => hiddenSet.has(item.code || item.key)).length}
        />
      )}
      {tab === 'form' && formLayoutPending && <ExtractLoading />}
      {tab === 'form' && !formLayoutPending && isSlotForm && (
        <SlotSheets
          layout={formLayout.slots}
          records={finalRecords}
          recipes={config?.slotRecipes || {}}
          specByCode={specByCode}
          hidden={hiddenCodes}
          onHidden={(next) => patchProject(activeProject.id, { hiddenMaterials: next })}
          onSelectKey={setSelectedKey}
          onOpenMapping={() => setTab('mapping')}
          isExported={(item) => !hiddenSet.has(item.code || item.key) && passesStatus(item)}
          statusOf={statusColumn === null || statusColumn === undefined ? null : (item) => recordStatus(item, statusColumn).raw}
        />
      )}
      {tab === 'form' && !formLayoutPending && !isSlotForm && status === 'ready' && (
        <RowEvaluations
          items={evalMode === 'row' ? evalItems : EMPTY_LIST}
          templates={evalTemplates}
          onSaveTemplates={saveEvalTemplates}
          onDecide={decideRows}
          mode={evalMode}
          onMode={(mode) => patchProject(activeProject.id, { evalMode: mode })}
          onOpenMaterial={setSelectedKey}
        />
      )}
      {tab === 'form' && !formLayoutPending && !isSlotForm && (
        <FormStage
          project={activeProject}
          records={syncedRecords}
          knowledge={knowledge}
          specTexts={specTexts}
          formEdits={activeProject.formEdits || {}}
          graphValues={activeCanvasValues}
          comparisonMode={comparisonMode}
          comparisonModes={COMPARISON_MODES}
          onComparisonMode={(mode) => patchProject(activeProject.id, { comparisonMode: mode })}
          hidden={hiddenCodes}
          onHidden={(next) => patchProject(activeProject.id, { hiddenMaterials: next })}
          specCropCodes={specOn ? Object.keys(specCrops?.crops || {}) : []}
          specOff={!specOn}
          onUploadImage={uploadImage}
          onSetImages={setImagesFor}
          selectedKey={selectedKey}
          onSelectKey={setSelectedKey}
          onJumpToTracking={() => setTab('tracking')}
          onSaveOverride={saveFormOverride}
          onClearOverride={clearFormOverride}
          evaluations={activeProject.evaluations || {}}
          onSaveEvaluation={saveEvaluation}
          rowEvalOf={evalMode === 'row' ? evalLookup : null}
          specFields={activeProject.specFields || {}}
          specRows={specByCode}
          editCount={Object.values(config?.edits || {}).reduce((sum, sheetEdits) => sum + Object.keys(sheetEdits).length, 0)}
        />
      )}
      </div>

      {crossRefOpen && status === 'ready' && !isSlotForm && (
        <CrossRef
          records={syncedRecords}
          specTexts={specTexts}
          selectedKey={selectedKey}
          onSelectKey={setSelectedKey}
          onClose={() => setCrossRefOpen(false)}
        />
      )}
      </div>
    </section>
  );
}

/* ---------------- FIX ---------------- */

function projectWarnings(project) {
  const warnings = [];
  sourceKinds.forEach((kind) => {
    const files = project.sources[kind.key] || [];
    if (!files.length) warnings.push({ level: 'warn', text: `Thiếu nguồn ${kind.label}.`, action: 'input' });
    const stale = unusableFiles(files);
    if (stale.length) warnings.push({ level: 'danger', text: `${kind.label} có ${stale.length} file chưa có dữ liệu server.`, action: 'input' });
  });
  if (isProjectReady(project) && !project.extract) {
    warnings.push({ level: 'warn', text: 'Đủ nguồn bắt buộc nhưng chưa cấu hình mapping Tracking.', action: 'extract' });
  }
  if (project.extract && countMapped(project) < 6) {
    warnings.push({ level: 'warn', text: `Mới map ${countMapped(project)} trường, cần kiểm tra lại các trường bắt buộc.`, action: 'extract' });
  }
  return warnings;
}

function ProjectDashboardCard({
  project, active, editing, editingName, setEditingName, onSelect, onStartEdit,
  onSaveEdit, onCancelEdit, onDelete, onDropOn,
}) {
  const readiness = projectReadiness(project);
  const mapped = countMapped(project);
  const warnings = projectWarnings(project);
  return (
    <article
      className={active ? 'project-card active' : 'project-card'}
      draggable
      onDragStart={(event) => event.dataTransfer.setData('text/plain', String(project.id))}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        onDropOn(Number(event.dataTransfer.getData('text/plain')));
      }}
      data-fix-context={`Dashboard - ${project.name}`}
      data-fix-kind="project"
    >
      <button className="project-grip no-fix" type="button" title="Kéo để đổi thứ tự">
        <GripVertical size={16} />
      </button>
      <button className="project-card-main" type="button" onClick={onSelect}>
        {editing ? (
          <input
            className="project-name-input no-fix"
            value={editingName}
            onChange={(event) => setEditingName(event.target.value)}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSaveEdit();
              if (event.key === 'Escape') onCancelEdit();
            }}
            autoFocus
          />
        ) : (
          <strong>{project.name}</strong>
        )}
        <small>
          {readiness.filled}/{readiness.total} nguồn
          {mapped ? ` · đã map ${mapped} trường` : ' · chưa mapping'}
          {warnings.length ? ` · ${warnings.length} cảnh báo` : ' · ổn'}
        </small>
        {/*
          * Two projects can carry the same name — the same job re-imported —
          * and one of them sits next to a delete button. The date is what
          * tells them apart before someone removes the wrong one.
          */}
        <small className="project-stamp">{projectStamp(project)}</small>
        <div className={readiness.pct === 100 ? 'progress-track done' : 'progress-track'}>
          <span style={{ width: `${readiness.pct}%` }} />
        </div>
      </button>
      <div className="project-actions no-fix">
        {editing ? (
          <>
            <button type="button" onClick={onSaveEdit} title="Lưu tên"><Save size={15} /></button>
            <button type="button" onClick={onCancelEdit} title="Huỷ"><X size={15} /></button>
          </>
        ) : (
          <button type="button" onClick={onStartEdit} title="Sửa tên"><Pencil size={15} /></button>
        )}
        <button className="danger" type="button" onClick={onDelete} title="Xoá dự án"><Trash2 size={15} /></button>
      </div>
    </article>
  );
}

function ProjectHealthPanel({ project, setActiveProjectId, setActiveModule }) {
  const readiness = projectReadiness(project);
  const warnings = projectWarnings(project);
  return (
    <aside className="project-health" data-fix-context="Dashboard - trang thai du an" data-fix-kind="status">
      <span className="eyebrow">Trạng thái dự án</span>
      <h3>{project.name}</h3>
      <div className="health-score">
        <strong>{readiness.pct}%</strong>
        <span>đủ nguồn đầu vào</span>
      </div>
      <div className="health-list">
        {sourceKinds.map((kind) => {
          const count = (project.sources[kind.key] || []).length;
          return (
            <div className={count ? 'health-row ok' : 'health-row warn'} key={kind.key}>
              {count ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
              <span>{kind.label}</span>
              <strong>{count ? `${count} file` : 'thiếu'}</strong>
            </div>
          );
        })}
        <div className={countMapped(project) ? 'health-row ok' : 'health-row warn'}>
          {countMapped(project) ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
          <span>Mapping</span>
          <strong>{countMapped(project) || 'chưa có'}</strong>
        </div>
      </div>
      <div className="warning-list">
        {warnings.length === 0 ? (
          <p className="health-ok"><CheckCircle2 size={15} /> Chưa thấy cảnh báo dữ liệu nền.</p>
        ) : warnings.map((warning) => (
          <button key={warning.text} className={`warning-item ${warning.level}`} type="button" onClick={() => setActiveModule(warning.action)}>
            <AlertTriangle size={15} />
            <span>{warning.text}</span>
          </button>
        ))}
      </div>
      <div className="health-actions no-fix">
        <button className="secondary-action" type="button" onClick={() => { setActiveProjectId(project.id); setActiveModule('input'); }}>Mở Input</button>
        <button className="primary-action" type="button" onClick={() => { setActiveProjectId(project.id); setActiveModule('extract'); }} disabled={!isProjectReady(project)}>Mở Trích lọc</button>
      </div>
    </aside>
  );
}

createRoot(document.getElementById('root')).render(<Crash><App /></Crash>);
