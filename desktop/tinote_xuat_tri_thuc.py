# -*- coding: utf-8 -*-
"""Xuất tri thức Ti-Note cho Ti-Vi — CHỈ ĐỌC kho Ti-Note, chỉ thư viện chuẩn.

    python tinote_xuat_tri_thuc.py --hien <Ti-Vi>/tri-thuc --ra <thư-mục-tạm> [--db <prototype.db>]

Ti-MAT 2.0.01 (user 05/12/2026: "kết nối với nguồn tri thức tivi phải luôn
được đồng bộ tự động mỗi khi có kiến thức mới"). `desktop/tiviSync.mjs` gọi
định kỳ; có thay đổi thì chuyển bản này cho `Ti-Vi/ops/cap_nhat_tri_thuc.py
--apply` — đường nạp tri thức có sẵn của Ti-Vi, với cửa chặn và sao lưu của nó.

Vì sao nằm ở Ti-MAT:
- Ti-Vi cấm sqlite/ORM trong cả `app/` lẫn `ops/` (tests/test_tivi.py) — tri
  thức của nó chỉ là tệp, để dữ liệu khách không có đường lọt vào.
- Không gọi `app.data_cli export` của Ti-Note: `app/database.py` LÀM VIỆC khi
  import (chép kho cũ, áp bản khôi phục đang chờ), còn `export_reference` ghi
  vào thư mục git của Ti-Note và xoá tệp nhóm cũ trước khi ghi. Ở đây chỉ mở
  `sqlite3 ... ?mode=ro` và ghi vào thư mục tạm.

Định dạng giống hệt `data_store.export_reference` của Ti-Note (khoá sắp xếp,
thụt lề 2, LF, cùng cột bỏ, cùng thứ tự). Đo 05/12 trên kho thật: 41/41 tệp
trùng mã băm với bản Ti-Vi đang dùng. Bỏ `vendor_capabilities` như
`make_release_data.py`. Bốn tệp viết tay mang nguyên từ bản Ti-Vi.

In ra một dòng JSON: {"thay_doi", "dau", "counts", "giam", "ra"}.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import sys
from datetime import datetime, timezone

DB_MAC_DINH = r"D:\Ti-Ecosystem\data\roaming\ti-note-desktop\prototype.db"
TEP_VIET_TAY = ("material-groups.json", "spec-library.json", "texture-library.json", "glossary-vi.json")
_REF_SKIP = ("id", "group_id", "created_at", "updated_at")
_CHILD_SKIP = _REF_SKIP + ("group_code", "times_used", "last_used_at")
_GROUP_SKIP = ("id", "created_at", "updated_at")
_CON = (
    ("area_rules", "material_group_area_rule", lambda r: (r.get("priority") or 0, r.get("area") or "")),
    ("items", "material_knowledge_item", lambda r: (r.get("kind") or "", r.get("priority") or 0, (r.get("content") or "")[:80])),
    ("spec_fields", "material_spec_template", lambda r: (r.get("priority") or 0, r.get("field_key") or "")),
    ("textures", "material_texture_asset", lambda r: (r.get("priority") or 0, r.get("label") or "")),
    ("decision_guides", "material_decision_guide", lambda r: (r.get("priority") or 0, r.get("area") or "")),
    ("price_references", "material_price_reference", lambda r: (r.get("brand") or "", r.get("product_code") or "")),
)
KHONG_GIAM = ("knowledge_groups", "knowledge_items", "knowledge_area_rules", "knowledge_spec_fields",
              "knowledge_decision_guides", "knowledge_textures", "interior_areas")


def _ket_noi(db):
    con = sqlite3.connect("file:" + os.path.abspath(db).replace("\\", "/") + "?mode=ro", uri=True, timeout=5)
    con.row_factory = sqlite3.Row
    return con


def _gia_tri(v, kieu):
    if v is None:
        return None
    if kieu.startswith("BOOL"):
        return bool(v)
    if kieu.startswith(("FLOAT", "REAL", "NUMERIC", "DECIMAL")):
        return float(v)
    if kieu.startswith("INT"):
        return int(v)
    if kieu.startswith(("DATETIME", "TIMESTAMP")) and isinstance(v, str):
        try:
            return datetime.fromisoformat(v).isoformat(timespec="seconds")
        except ValueError:
            return v
    return v


def _dong(con, bang, skip, where="", tham_so=()):
    kieu = {r["name"]: (r["type"] or "").upper() for r in con.execute(f"pragma table_info({bang})")}
    if not kieu:
        return []
    return [{k: _gia_tri(r[k], kieu.get(k, "")) for k in r.keys() if k not in skip}
            for r in con.execute(f"select * from {bang} {where} order by rowid", tham_so)]


def _json(payload):
    return json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def _bam(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def dung(db, hien):
    tep, dem = {}, {}
    con = _ket_noi(db)
    try:
        areas = _dong(con, "interior_area", ("id", "created_at"))
        areas.sort(key=lambda a: (a.get("sort_order") if a.get("sort_order") is not None else 1e9, a.get("name") or ""))
        tep["interior-areas.json"] = _json(areas)
        dem["interior_areas"] = len(areas)
        tong = {k: 0 for k, _, _ in _CON}
        nhom = _dong(con, "material_group_knowledge", _GROUP_SKIP)
        nhom.sort(key=lambda g: g.get("code") or "")
        for g in nhom:
            for khoa, bang, sap in _CON:
                rows = _dong(con, bang, _CHILD_SKIP, "where group_code = ?", (g["code"],))
                rows.sort(key=sap)
                g[khoa] = rows
                tong[khoa] += len(rows)
            tep[f"knowledge/{g['code']}.json"] = _json(g)
        dem["knowledge_groups"] = len(nhom)
        dem.update({"knowledge_" + k: v for k, v in tong.items()})
    finally:
        con.close()
    for ten in TEP_VIET_TAY:
        p = os.path.join(hien, ten)
        if os.path.isfile(p):
            with open(p, "rb") as f:
                tep[ten] = f.read().replace(b"\r\n", b"\n").decode("utf-8")
    try:
        dem["material_groups"] = len(json.loads(tep["material-groups.json"]))
        spec = json.loads(tep["spec-library.json"]).get("groups") or {}
        dem["spec_library_groups"] = len(spec)
        dem["spec_library_rows"] = sum(len(g.get("specs") or []) for g in spec.values())
        tex = json.loads(tep.get("texture-library.json", "{}")).get("groups") or {}
        dem["texture_library_groups"] = len(tex)
        dem["texture_library_looks"] = sum(len(g.get("looks") or []) for g in tex.values())
    except (KeyError, ValueError):
        pass
    return tep, dem


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=os.environ.get("TINOTE_DB") or DB_MAC_DINH)
    ap.add_argument("--hien", required=True)
    ap.add_argument("--ra", required=True)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if not os.path.isfile(a.db):
        print(json.dumps({"loi": f"không thấy kho Ti-Note: {a.db}"}, ensure_ascii=False))
        return 2
    tep, dem = dung(a.db, a.hien)
    bam = {f"reference/{k}": _bam(v) for k, v in sorted(tep.items())}
    try:
        with open(os.path.join(a.hien, "manifest.json"), encoding="utf-8") as f:
            hien = json.load(f)
    except (OSError, ValueError):
        hien = {}
    thay_doi = bam != hien.get("sha256")
    cu = hien.get("counts") or {}
    giam = {k: [cu.get(k), dem.get(k)] for k in KHONG_GIAM
            if isinstance(cu.get(k), int) and (dem.get(k) or 0) < cu[k]}
    ra = os.path.join(a.ra, "reference")
    if thay_doi:
        if os.path.isdir(ra):
            shutil.rmtree(ra)
        os.makedirs(os.path.join(ra, "knowledge"))
        for rel, text in tep.items():
            with open(os.path.join(ra, rel), "w", encoding="utf-8", newline="\n") as f:
                f.write(text)
        with open(os.path.join(ra, "manifest.json"), "w", encoding="utf-8", newline="\n") as f:
            f.write(_json({
                "app": "Ti-Note", "section": "reference", "schema_version": 2,
                "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "counts": dict(sorted(dem.items())), "sha256": bam,
                "excluded": {"vendor_capabilities": "bi mat theo make_release_data.py (DROP); ca khoa bi bo khoi moi file nhom"},
            }))
    print(json.dumps({"thay_doi": thay_doi, "dau": _bam(json.dumps(bam, sort_keys=True)),
                      "counts": dem, "giam": giam, "ra": ra if thay_doi else None}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
