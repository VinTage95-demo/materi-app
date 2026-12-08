import React, { useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';

/*
 * Sửa ảnh của một ô: thêm, bớt, thay.
 *
 * Cùng một bộ điều khiển dùng ở hai chỗ — ô ảnh trong sheet nguồn và dòng ảnh
 * trong cửa sổ preview — vì đó là **cùng một dữ liệu**. Viết hai bản thì sớm
 * muộn hai chỗ lệch nhau, và người dùng sẽ không biết bên nào là thật.
 *
 * Ảnh thêm vào được lưu thành file trong kho của dự án; file Excel nguồn không
 * bị đụng tới. Bỏ một ảnh nghĩa là ô ấy không dùng nó nữa, không phải xoá file.
 */

export default function ImageEditor({ images = [], onChange, onUpload, compact = false, label = 'ảnh' }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function add(files) {
    const picked = [...(files || [])];
    if (!picked.length) return;
    setBusy(true);
    setError('');
    try {
      const added = [];
      for (const file of picked) {
        const ref = await onUpload(file);
        if (ref) added.push(ref);
      }
      if (added.length) onChange([...images, ...added]);
      else setError('Không lưu được ảnh.');
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`img-edit${compact ? ' is-compact' : ''}`}>
      <ul className="img-edit-list">
        {images.map((image, at) => (
          <li key={`${image.name || image.url}-${at}`}>
            {image.url
              ? <img src={image.url} alt={image.name || label} loading="lazy" />
              : <span className="img-edit-blank">{image.name || '—'}</span>}
            <button
              type="button"
              title="Bỏ ảnh này khỏi ô"
              onClick={() => onChange(images.filter((_, i) => i !== at))}
            >
              <X size={11} />
            </button>
          </li>
        ))}
      </ul>

      <input
        ref={inputRef}
        className="hidden-input"
        type="file"
        accept="image/*"
        multiple
        onChange={(event) => { add(event.target.files); event.target.value = ''; }}
      />
      <button type="button" className="img-edit-add" onClick={() => inputRef.current?.click()} disabled={busy}>
        <ImagePlus size={13} />
        {busy ? 'Đang lưu…' : images.length ? 'Thêm ảnh' : `Thêm ${label}`}
      </button>
      {error && <span className="img-edit-error">{error}</span>}
    </div>
  );
}
