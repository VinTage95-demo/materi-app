"""Build a blank MAT form from the owner's approved SA-ST02 dossier.

Everything that makes the form the form is kept byte for byte: styles, borders,
column widths, row heights, merges, print setup, the table, the Turner logo,
and the orange cells the form answers for itself. Everything that belongs to
SA-ST02 alone is taken out.
"""
import os
import re
import zipfile

SRC = r'C:\Users\Admin\Downloads\8412_SAMR_MAT FORM.xlsx'
OUT_DIR = r'C:\Users\Admin\AppData\Local\Temp\claude\template'
OUT = os.path.join(OUT_DIR, '8412_SAMR_MAT FORM - BLANK.xlsx')

# Cells that carried SA-ST02's own answers. The orange defaults are NOT here:
# C8:C15, C16, D16, E16 and rows 17-18 are the form's own words and stay.
CLEAR = (
    ['C4', 'C5', 'H4']                      # material type, location, submission no.
    + ['C7', 'D7', 'E7']                    # general requirement
    + ['D8', 'E8']                          # the two reference pictures
    + [f'{col}{row}' for row in range(9, 16) for col in 'DE']
    + [f'F{row}' for row in range(7, 17)]   # the contractor's evaluation sentence
    + ['A21']                               # the contract-option picture pane
)

# Parts that exist only because SA-ST02 had pictures placed in cells.
DROP_PARTS = {
    'xl/metadata.xml',
    'xl/richData/richValueRel.xml',
    'xl/richData/rdrichvalue.xml',
    'xl/richData/rdrichvaluestructure.xml',
    'xl/richData/rdRichValueTypes.xml',
    'xl/richData/_rels/richValueRel.xml.rels',
    'xl/media/image1.png',   # in-cell: requirement photo
    'xl/media/image2.png',   # in-cell: submission photo
    'xl/media/image3.png',   # in-cell: contract-option pane
    'xl/media/image5.png',   # floating: approved-sample pane
    'xl/calcChain.xml',      # Excel rebuilds this
}


def blank_cell(match):
    """Empty a cell but keep its style, so the form still looks like itself."""
    ref, attrs = match.group(1), match.group(2)
    if ref not in CLEAR:
        return match.group(0)
    kept = re.sub(r'\s+(t|vm)="[^"]*"', '', attrs).rstrip()
    return f'<c r="{ref}"{kept}/>'


def rewrite_sheet(xml):
    xml = re.sub(r'<c r="([A-Z]+\d+)"([^>]*?)(?:/>|>.*?</c>)', blank_cell, xml, flags=re.S)
    # The dimension shrinks by nothing — the panes still run to row 45.
    return xml


def rewrite_drawing(xml):
    """Keep the Turner logo, drop the approved-sample photo."""
    def keep(match):
        return '' if 'rId2' in match.group(0) else match.group(0)
    return re.sub(r'<xdr:twoCellAnchor.*?</xdr:twoCellAnchor>', keep, xml, flags=re.S)


def rewrite_drawing_rels(xml):
    return re.sub(r'<Relationship Id="rId2"[^>]*/>', '', xml)


def rewrite_content_types(xml):
    for part in DROP_PARTS:
        xml = re.sub(r'<Override PartName="/%s"[^>]*/>' % re.escape(part), '', xml)
    return xml


def rewrite_workbook_rels(xml):
    for kind in ['sheetMetadata', 'richValueRel', 'rdRichValue', 'rdRichValueStructure', 'rdRichValueTypes']:
        xml = re.sub(r'<Relationship [^>]*Type="[^"]*/%s"[^>]*/>' % kind, '', xml)
    return xml


os.makedirs(OUT_DIR, exist_ok=True)
reader = zipfile.ZipFile(SRC)
rewriters = {
    'xl/worksheets/sheet1.xml': rewrite_sheet,
    'xl/drawings/drawing1.xml': rewrite_drawing,
    'xl/drawings/_rels/drawing1.xml.rels': rewrite_drawing_rels,
    '[Content_Types].xml': rewrite_content_types,
    'xl/_rels/workbook.xml.rels': rewrite_workbook_rels,
}

with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as out:
    for item in reader.infolist():
        if item.filename in DROP_PARTS:
            continue
        data = reader.read(item.filename)
        fn = rewriters.get(item.filename)
        if fn:
            data = fn(data.decode('utf-8')).encode('utf-8')
        out.writestr(item, data)

print('wrote', OUT, os.path.getsize(OUT), 'bytes')

# --- prove what came out ---------------------------------------------------
z = zipfile.ZipFile(OUT)
xml = z.read('xl/worksheets/sheet1.xml').decode('utf-8')
shared = re.findall(r'<si>(.*?)</si>', z.read('xl/sharedStrings.xml').decode('utf-8'), re.S)
txt = lambda si: ''.join(re.findall(r'<t[^>]*>(.*?)</t>', si, re.S))


def val(ref):
    m = re.search(r'<c r="%s"([^>]*?)(?:/>|>(.*?)</c>)' % ref, xml, re.S)
    if not m:
        return ''
    a, b = m.group(1), m.group(2) or ''
    v = re.search(r'<v>(.*?)</v>', b, re.S)
    if ' t="s"' in a and v:
        return txt(shared[int(v.group(1))])
    return v.group(1) if v else ''


print()
print('con lai #VALUE! hay vm:', 'vm="' in xml, '#VALUE!' in xml)
print('media:', sorted(n for n in z.namelist() if n.startswith('xl/media/')))
print('richData/metadata:', [n for n in z.namelist() if 'rich' in n or n.endswith('metadata.xml')] or 'da bo')
print('merges:', re.findall(r'<mergeCell ref="([^"]+)"', xml))
print('dimension:', re.search(r'<dimension ref="([^"]+)"', xml).group(1))
print()
for r in range(1, 22):
    cells = [(c, val(c + str(r))) for c in 'ABCDEFGH']
    cells = [(c, v) for c, v in cells if v]
    if cells:
        print(r, ' '.join('%s=%r' % (c, v.replace('\n', '/')[:34]) for c, v in cells))
