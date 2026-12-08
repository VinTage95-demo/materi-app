import React, { useMemo, useState } from 'react';
import { useCanvas } from './store.js';
import { FOLDERS } from './tree.js';
import { normalize } from '../tracking.js';

/*
 * Cây nguồn dữ liệu.
 *
 * Thư mục → file → sheet → cột. Nạp file vào thư mục thì nó tự bung ra tới
 * từng cột, kèm chấm màu cho biết cột đó thuộc vùng nào của Tracking. Bấm một
 * lá là đưa nó lên canvas — cây giữ mọi thứ, canvas chỉ giữ thứ đang map.
 */

const ZONE_COLOUR = {
  common: '#f79646',
  contract: '#ff453a',
  agreement: '#ffd60a',
  proposal: '#00b050',
  review: '#bf5af2',
};

const KIND_LABEL = { file: 'file', sheet: 'sheet', column: 'cột', field: 'trường', asset: 'tệp' };

function matches(node, needle) {
  if (!needle) return true;
  if (normalize(node.label).includes(needle)) return true;
  if (node.ref && normalize(node.ref).includes(needle)) return true;
  return (node.children || []).some((child) => matches(child, needle));
}

function Branch({ node, depth, needle, onPick, placed, onDrop }) {
  const [open, setOpen] = useState(depth < 2);
  const kids = (node.children || []).filter((child) => matches(child, needle));
  const isLeaf = !node.children || node.children.length === 0;
  const onCanvas = (node.kind === 'column' || node.kind === 'sheet')
    ? placed.has(`tbl::${node.fileId}::${node.sheetName}`)
    : node.kind === 'field' ? placed.has('tbl::form::fields') : false;

  return (
    <li className="tree-branch">
      <div className="tree-row" style={{ paddingLeft: 8 + depth * 13 }}>
        {!isLeaf ? (
          <button type="button" className="tree-twist" onClick={() => setOpen(!open)} aria-label={open ? 'Thu gọn' : 'Mở rộng'}>
            {open ? '▾' : '▸'}
          </button>
        ) : <span className="tree-twist" />}

        {node.zone && <i className="tree-zone" style={{ background: ZONE_COLOUR[node.zone] }} title={`Vùng ${node.zone}`} />}

        <button
          type="button"
          className={`tree-label${onCanvas ? ' is-placed' : ''}`}
          onClick={() => (isLeaf ? onPick(node) : setOpen(!open))}
          title={node.ref ? `${node.label} · ${node.ref}` : node.label}
          /*
           * Kéo được sang canvas, không chỉ bấm.
           *
           * Bấm thì phải đoán nó sẽ rơi vào đâu; kéo thì người dùng tự đặt.
           * Giữ cả hai vì bấm vẫn nhanh hơn khi chỉ thêm một cột.
           */
          draggable={isLeaf || node.kind === 'sheet'}
          onDragStart={(event) => {
            event.dataTransfer.setData('application/x-timat-leaf', JSON.stringify(node));
            event.dataTransfer.effectAllowed = 'copy';
          }}
        >
          <span className="tree-text">{node.label}</span>
          {node.ref && <span className="tree-ref">{node.ref}</span>}
          {!isLeaf && <span className="tree-count">{node.children.length}</span>}
          {isLeaf && <span className="tree-kind">{KIND_LABEL[node.kind] || ''}</span>}
        </button>

        {/* Bỏ một file khỏi cây. Mapping vẫn còn và báo thiếu nguồn. */}
        {onDrop && (node.kind === 'file' || node.kind === 'asset') ? (
          <button
            type="button"
            className="tree-drop"
            title="Bỏ file này khỏi nguồn"
            onClick={(event) => { event.stopPropagation(); onDrop(node); }}
          >
            ×
          </button>
        ) : null}
      </div>
      {open && kids.length > 0 && (
        <ul className="tree-list">
          {kids.map((child) => (
            <Branch key={child.id} node={child} depth={depth + 1} needle={needle} onPick={onPick} placed={placed} onDrop={onDrop} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function Tree({ readOnly = false }) {
  const tree = useCanvas((s) => s.tree);
  const nodes = useCanvas((s) => s.nodes);
  const filter = useCanvas((s) => s.filter);
  const setFilter = useCanvas((s) => s.setFilter);
  const addFiles = useCanvas((s) => s.addFiles);
  const addFromTree = useCanvas((s) => s.addFromTree);
  const removeFile = useCanvas((s) => s.removeFile);
  const onDrop = (node) => removeFile(node.fileId || node.id);

  const placed = useMemo(() => new Set(nodes.map((n) => n.id)), [nodes]);
  const needle = normalize(filter.text);

  return (
    <aside className="side tree" data-fix-context="Canvas - cay nguon" data-fix-kind="list">
      <div className="tree-head">
        <div className="rail-title">Nguồn dữ liệu</div>
        <input
          className="tree-search"
          type="search"
          value={filter.text}
          placeholder="Tìm file, sheet, cột…"
          onChange={(event) => setFilter({ text: event.target.value })}
        />
      </div>

      <div className="tree-scroll">
        {FOLDERS.map((folder) => {
          const branches = tree.filter((b) => b.folderId === folder.id).filter((b) => matches(b, needle));
          return (
            <section key={folder.id} className="tree-folder">
              <header className="tree-folder-head">
                <div>
                  <strong>{folder.label}</strong>
                  <small>{folder.hint}</small>
                </div>
                {/* Nhúng trong app chính thì nguồn do dự án quản; hai chỗ nạp file là hai chỗ để nhầm. */}
                {!readOnly && (
                  <label className="tree-add" title={`Nạp file vào ${folder.label}`}>
                    +
                    <input
                      type="file"
                      multiple
                      accept={folder.accept}
                      onChange={(event) => { addFiles(folder.id, event.target.files); event.target.value = ''; }}
                    />
                  </label>
                )}
              </header>
              {branches.length ? (
                <ul className="tree-list">
                  {branches.map((branch) => (
                    <Branch key={branch.id} node={branch} depth={0} needle={needle} onPick={addFromTree} placed={placed} onDrop={readOnly ? null : onDrop} />
                  ))}
                </ul>
              ) : (
                <p className="tree-empty">Chưa nạp file nào.</p>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
