import json
import sys
from pathlib import Path

import openpyxl
import pdfplumber


def cell_value(value):
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def nonempty_rows(ws, max_row=80, max_col=8):
    rows = []
    for row in ws.iter_rows(min_row=1, max_row=min(ws.max_row, max_row), min_col=1, max_col=max_col):
        values = [cell_value(cell.value) for cell in row]
        if any(value not in (None, "") for value in values):
            rows.append({
                "row": row[0].row,
                "values": values,
            })
    return rows


def workbook_summary(path):
    wb = openpyxl.load_workbook(path, data_only=False)
    out = {
        "path": str(path),
        "sheets": [],
    }
    for ws in wb.worksheets[:8]:
        out["sheets"].append({
            "name": ws.title,
            "max_row": ws.max_row,
            "max_column": ws.max_column,
            "print_area": ws.print_area,
            "row_breaks": [brk.id for brk in ws.row_breaks.brk],
            "col_breaks": [brk.id for brk in ws.col_breaks.brk],
            "merged": [str(rng) for rng in list(ws.merged_cells.ranges)[:20]],
            "rows": nonempty_rows(ws),
        })
    return out


def pdf_summary(path):
    out = {
        "path": str(path),
        "pages": [],
    }
    with pdfplumber.open(path) as pdf:
        for index, page in enumerate(pdf.pages[:6], start=1):
            text = page.extract_text(x_tolerance=1, y_tolerance=3) or ""
            lines = [line for line in text.splitlines() if line.strip()]
            out["pages"].append({
                "page": index,
                "width": page.width,
                "height": page.height,
                "lines": lines[:80],
            })
    return out


if __name__ == "__main__":
    workbook = Path(sys.argv[1])
    pdf = Path(sys.argv[2])
    print(json.dumps({
        "workbook": workbook_summary(workbook),
        "pdf": pdf_summary(pdf),
    }, ensure_ascii=False, indent=2))
