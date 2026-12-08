import React, { useEffect, useRef, useState } from 'react';
import { Brain, X } from 'lucide-react';

const KNOWLEDGE_URL = import.meta.env.VITE_TIVI_URL || 'http://127.0.0.1:8200';

/*
 * Nút Ti-Vi tự nói đã nối hay chưa (2.0.03). Trước đó nút trông giống nhau dù
 * Ti-Vi chạy hay tắt — anh Vinh 07/12: "Vẫn chưa có dấu hiệu gì cho thấy đã kết
 * nối". Hỏi `/tivi/health` mỗi 15 giây; chấm xanh + số mục tri thức khi nối,
 * chấm xám khi Ti-Vi chưa chạy (Ti-MAT tự bật lại trong vòng một phút).
 */
async function hoiTiVi() {
  const ctl = new AbortController();
  const hen = setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch(`${KNOWLEDGE_URL}/tivi/health`, { signal: ctl.signal });
    const body = await res.json();
    if (body?.san_pham?.ten !== 'Ti-Vi') return { state: 'other' };
    return { state: 'ok', muc: body?.tri_thuc?.so_luong?.muc ?? null, khop: body?.tri_thuc?.toan_ven?.khop !== false };
  } catch {
    return { state: 'off' };
  } finally {
    clearTimeout(hen);
  }
}

export default function SharedKnowledge() {
  const [open, setOpen] = useState(false);
  const [tt, setTt] = useState({ state: 'checking' });
  const dialog = useRef(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  useEffect(() => {
    let huy = false;
    const soi = () => hoiTiVi().then((kq) => { if (!huy) setTt(kq); });
    soi();
    const nhip = setInterval(soi, 15000);
    return () => { huy = true; clearInterval(nhip); };
  }, []);
  const noi = tt.state === 'ok' && tt.khop;
  const mau = noi ? '#22c55e' : tt.state === 'checking' ? '#eab308' : '#9ca3af';
  const nhan = noi ? `Ti-Vi · ${tt.muc ?? '?'} mục` : 'Ti-Vi';
  const goiY = noi
    ? `Đã nối tri thức Ti-Vi: ${tt.muc ?? '?'} mục, toàn vẹn khớp bản kê. Bấm để mở bảng tri thức.`
    : tt.state === 'ok' ? 'Ti-Vi đang chạy nhưng tri thức lệch bản kê — chưa dùng để gợi ý.'
      : tt.state === 'other' ? 'Cổng 8200 là chương trình khác, không phải Ti-Vi.'
        : tt.state === 'checking' ? 'Đang kiểm tra Ti-Vi…'
          : 'Ti-Vi chưa chạy — Ti-MAT tự bật lại trong vòng một phút.';
  return <>
    <button type="button" className="ghost-action no-fix" title={goiY} aria-label={goiY} onClick={() => setOpen(true)}>
      <Brain size={15} /> {nhan}
      <span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: mau, marginLeft: 6, boxShadow: noi ? '0 0 0 3px rgba(34,197,94,.18)' : 'none' }} />
    </button>
    <dialog ref={dialog} onClose={() => setOpen(false)} style={{ width: 'min(760px, 94vw)', height: 'min(820px, 92vh)', padding: 0, border: '1px solid #d5ded8', borderRadius: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: 6 }}><button type="button" className="ghost-action" title="Đóng tri thức" onClick={() => setOpen(false)}><X size={18} /></button></div>
      {open && <iframe title="Tri thức Ti-Vi dùng chung" src={`${KNOWLEDGE_URL}/tivi/knowledge/panel`} style={{ width: '100%', height: 'calc(100% - 42px)', border: 0 }} />}
    </dialog>
  </>;
}
