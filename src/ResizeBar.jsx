import React, { useEffect, useRef } from 'react';

/*
 * Thanh kéo đổi chiều cao, đặt ngay dưới một khung cuộn (lưới Tracking, cây vật
 * liệu). User 19/09: hai khung này chật, "không resize được để theo dõi" —
 * `resize: vertical` của CSS có nút kéo 10px ở góc và bị `max-height` chặn lại.
 *
 * Thanh này rộng hết khung, kéo được bằng chuột hoặc phím ↑↓, bấm đúp để về
 * mặc định; chiều cao nhớ theo từng khung (localStorage), mở lại vẫn như cũ.
 */
const read = (key) => {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
};
const write = (key, value) => {
  try {
    if (value) localStorage.setItem(key, String(Math.round(value)));
    else localStorage.removeItem(key);
  } catch { /* bộ nhớ trình duyệt bị chặn: vẫn kéo được, chỉ không nhớ */ }
};

export default function ResizeBar({ targetRef, storageKey, min = 200, label = 'Kéo để đổi chiều cao' }) {
  const drag = useRef(null);

  const apply = (height) => {
    const el = targetRef.current;
    if (!el) return;
    if (height) {
      el.style.height = `${Math.max(min, height)}px`;
      el.style.maxHeight = 'none';
    } else {
      el.style.height = '';
      el.style.maxHeight = '';
    }
  };

  useEffect(() => { apply(read(storageKey)); }, [storageKey]);

  const onPointerDown = (event) => {
    const el = targetRef.current;
    if (!el) return;
    event.preventDefault();
    drag.current = { y: event.clientY, h: el.getBoundingClientRect().height };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (!drag.current) return;
    const height = Math.max(min, drag.current.h + event.clientY - drag.current.y);
    apply(height);
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    write(storageKey, targetRef.current?.getBoundingClientRect().height);
  };
  const onKeyDown = (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const now = targetRef.current?.getBoundingClientRect().height || min;
    const height = Math.max(min, now + (event.key === 'ArrowDown' ? 40 : -40));
    apply(height);
    write(storageKey, height);
  };
  const reset = () => { apply(0); write(storageKey, 0); };

  return (
    <div
      className="resize-bar no-fix"
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      title={`${label} · bấm đúp để về mặc định`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    >
      <span />
    </div>
  );
}
