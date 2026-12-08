from __future__ import annotations

import csv
import json
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(r"C:\Users\Admin\OneDrive\Desktop\88fddd132f878c94fabfc87c50129399.jpg")
OUT_DIR = ROOT / "output" / "armchair-example"

SPEC = {
    "project": "FUR Projection Lab - sample run",
    "itemCode": "LF-09",
    "itemName": "Ghe thu gian / lounge armchair",
    "furType": "Loose FUR",
    "objectRecipe": "Armchair",
    "referenceImage": str(SOURCE),
    "overallSize": "800 x 900 x 760 mm (W x D x H) - confirmed",
    "seatHeight": "420 mm - within TTTA sofa/relax chair standard range 380-450 mm",
    "seatDepth": "650 mm - based on minimum 500 mm plus 120-150 mm back cushion allowance",
    "innerSeatWidth": ">= 480 mm clear sitting width",
    "armHeight": "180-230 mm above sitting surface where arm support applies",
    "backRestHeight": "500 mm or above for formal/high-back lounge profile",
    "views": "Mat dung, mat canh, mat bang",
    "materials": "Khung den dan wicker/kim loai; dem va goi vai mau kem",
    "finish": "Khung den texture dan; dem vai mau kem theo anh tham chieu",
    "hardware": "Chan sat/khung do nghieng; chi tiet can xac nhan voi nha san xuat",
    "manufacturingNotes": (
        "Kich thuoc tong the da xac nhan: W800 x D900 x H760. "
        "Cac thong so phu ap dung theo tieu chuan FUR training; can xac nhan cau tao khung, vat lieu va lien ket truoc khi san xuat."
    ),
}


def get_pixel(data, width, x, y):
    index = (y * width + x) * 3
    return data[index], data[index + 1], data[index + 2]


def color_distance(a, b):
    return sum((a[i] - b[i]) ** 2 for i in range(3)) ** 0.5


def largest_component(mask, width, height):
    visited = bytearray(width * height)
    best = []
    neighbors = (-width, width, -1, 1)

    for start, value in enumerate(mask):
        if not value or visited[start]:
            continue
        queue = deque([start])
        visited[start] = 1
        component = []
        while queue:
            current = queue.popleft()
            component.append(current)
            x = current % width
            for offset in neighbors:
                nxt = current + offset
                if nxt < 0 or nxt >= width * height:
                    continue
                if offset == -1 and x == 0:
                    continue
                if offset == 1 and x == width - 1:
                    continue
                if mask[nxt] and not visited[nxt]:
                    visited[nxt] = 1
                    queue.append(nxt)
        if len(component) > len(best):
            best = component

    cleaned = bytearray(width * height)
    for index in best:
        cleaned[index] = 255
    return cleaned


def remove_background():
    image = Image.open(SOURCE).convert("RGB")
    width, height = image.size
    data = image.tobytes()
    sample_points = [
        (5, 5),
        (width - 6, 5),
        (5, height - 6),
        (width - 6, height - 6),
        (width // 2, 5),
        (width // 2, height - 6),
    ]
    samples = [get_pixel(data, width, x, y) for x, y in sample_points]
    bg = tuple(sum(sample[i] for sample in samples) / len(samples) for i in range(3))
    distances = []
    for y in range(0, height, 4):
        for x in range(0, width, 4):
            distances.append(color_distance(get_pixel(data, width, x, y), bg))
    distances.sort()
    threshold = max(22, distances[int(len(distances) * 0.62)] * 1.35)

    mask = bytearray(width * height)
    for y in range(height):
        for x in range(width):
            distance = color_distance(get_pixel(data, width, x, y), bg)
            if distance > threshold:
                mask[y * width + x] = 255

    mask = largest_component(mask, width, height)
    alpha = Image.frombytes("L", (width, height), bytes(mask))
    alpha = alpha.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1.2))
    cutout = image.convert("RGBA")
    cutout.putalpha(alpha)
    output = OUT_DIR / "LF-09-reference-cutout.png"
    cutout.save(output)
    bbox = alpha.point(lambda p: 255 if p > 12 else 0).getbbox()
    return output, bbox, threshold


def technical_svg():
    return """<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="980" viewBox="0 0 1600 980">
  <style>
    .frame{fill:#fffdfa;stroke:#d7cab8;stroke-width:2}
    .obj{fill:#eadcc7;stroke:#1d1d1b;stroke-width:3;stroke-linejoin:round;stroke-linecap:round}
    .framepart{fill:none;stroke:#1d1d1b;stroke-width:5;stroke-linejoin:round;stroke-linecap:round}
    .thin{fill:none;stroke:#1d1d1b;stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round}
    .hidden{fill:none;stroke:#1d1d1b;stroke-width:2.2;stroke-dasharray:14 12}
    .dim{stroke:#1d1d1b;stroke-width:1.7;marker-start:url(#arrow);marker-end:url(#arrow)}
    text{font-family:Arial,sans-serif;fill:#111;font-weight:700}
    .label{font-size:24px}
    .dimtext{font-size:22px}
    .note{font-size:18px;font-weight:500;fill:#555}
  </style>
  <defs>
    <marker id="arrow" markerWidth="10" markerHeight="10" refX="5" refY="5" orient="auto">
      <path d="M0,0 L10,5 L0,10 Z" fill="#1d1d1b"/>
    </marker>
  </defs>

  <rect x="55" y="70" width="430" height="620" class="frame"/>
  <rect x="585" y="70" width="430" height="620" class="frame"/>
  <rect x="1115" y="70" width="430" height="620" class="frame"/>
  <text x="80" y="118" class="label">MAT DUNG</text>
  <text x="610" y="118" class="label">MAT CANH</text>
  <text x="1140" y="118" class="label">MAT BANG</text>

  <!-- Front view: armchair recipe fitted to 800W x 760H -->
  <path class="obj" d="M132 422 Q270 372 408 422 L385 518 Q270 565 155 518 Z"/>
  <path class="obj" d="M156 295 Q270 225 384 295 L408 425 Q270 376 132 425 Z"/>
  <path class="thin" d="M128 420 Q270 362 412 420"/>
  <path class="thin" d="M170 300 Q270 250 370 300"/>
  <path class="hidden" d="M270 288 L270 520"/>
  <path class="framepart" d="M120 515 L92 640"/>
  <path class="framepart" d="M420 515 L448 640"/>
  <path class="framepart" d="M100 640 L450 640"/>

  <!-- Side view: visible reclined profile from reference image -->
  <path class="framepart" d="M660 632 L705 300 Q735 214 828 200 Q928 225 956 332 L975 505"/>
  <path class="obj" d="M678 402 Q780 377 953 402 L915 492 L705 492 Z"/>
  <path class="obj" d="M705 305 Q788 235 908 292 L938 404 Q798 376 678 404 Z"/>
  <path class="thin" d="M700 401 Q810 372 956 401"/>
  <path class="hidden" d="M732 492 L706 632"/>
  <path class="framepart" d="M698 632 L942 632"/>
  <path class="framepart" d="M942 632 L985 730"/>
  <path class="framepart" d="M705 632 L638 720"/>

  <!-- Top view: cushion and frame envelope -->
  <rect x="1170" y="210" width="320" height="385" rx="54" class="obj"/>
  <path class="thin" d="M1195 382 Q1330 328 1465 382"/>
  <path class="thin" d="M1195 435 Q1330 492 1465 435"/>
  <line x1="1330" y1="226" x2="1330" y2="578" class="hidden"/>
  <line x1="1188" y1="402" x2="1472" y2="402" class="hidden"/>

  <!-- Dimensions -->
  <line x1="92" y1="735" x2="448" y2="735" class="dim"/>
  <text x="228" y="725" class="dimtext">800 W</text>
  <line x1="30" y1="200" x2="30" y2="640" class="dim"/>
  <text x="17" y="450" class="dimtext" transform="rotate(-90 17 450)">760 H</text>

  <line x1="638" y1="770" x2="985" y2="770" class="dim"/>
  <text x="775" y="760" class="dimtext">900 D</text>
  <line x1="1040" y1="200" x2="1040" y2="720" class="dim"/>
  <text x="1027" y="490" class="dimtext" transform="rotate(-90 1027 490)">760 H</text>

  <line x1="1170" y1="735" x2="1490" y2="735" class="dim"/>
  <text x="1288" y="725" class="dimtext">800 W</text>
  <line x1="1570" y1="210" x2="1570" y2="595" class="dim"/>
  <text x="1557" y="435" class="dimtext" transform="rotate(-90 1557 435)">900 D</text>

  <text x="55" y="820" class="label">LF-09 - GHE THU GIAN / LOUNGE ARMCHAIR</text>
  <text x="55" y="858" class="note">Quy cach da xac nhan: 800 x 900 x 760 mm. Thong so phu ap dung theo tieu chuan FUR training.</text>
  <text x="55" y="892" class="note">Thanh phan nhan dien: khung lung nghieng, dem ngoi, goi tua, khung den dan/wicker, chan nghieng.</text>
</svg>
"""


def write_spec():
    json_path = OUT_DIR / "LF-09-spec.json"
    csv_path = OUT_DIR / "LF-09-spec.csv"
    json_path.write_text(json.dumps(SPEC, ensure_ascii=False, indent=2), encoding="utf-8")
    with csv_path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle)
        writer.writerow(["field", "value"])
        for key, value in SPEC.items():
            writer.writerow([key, value])
    return json_path, csv_path


def font(size):
    for name in ("arial.ttf", "Arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def q(p0, p1, p2, steps=28):
    return [
        (
            (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t**2 * p2[0],
            (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t**2 * p2[1],
        )
        for t in [i / steps for i in range(steps + 1)]
    ]


def draw_curve(draw, points, width=3):
    draw.line([(round(x), round(y)) for x, y in points], fill=(20, 20, 20), width=width, joint="curve")


def draw_poly(draw, points, width=3, fill=None):
    if fill:
        draw.polygon(points, fill=fill)
    draw.line(points + [points[0]], fill=(20, 20, 20), width=width, joint="curve")


def draw_dim(draw, a, b, label, vertical=False, scale=1):
    line_w = max(1, int(2 * scale))
    text_font = font(int(28 * scale))
    draw.line([a, b], fill=(20, 20, 20), width=line_w)
    for pt, sign in ((a, 1), (b, -1)):
        x, y = pt
        if vertical:
            draw.polygon([(x, y), (x - 7 * scale, y + 18 * sign * scale), (x + 7 * scale, y + 18 * sign * scale)], fill=(20, 20, 20))
            draw.line([(x - 34 * scale, y), (x + 34 * scale, y)], fill=(20, 20, 20), width=line_w)
        else:
            draw.polygon([(x, y), (x + 18 * sign * scale, y - 7 * scale), (x + 18 * sign * scale, y + 7 * scale)], fill=(20, 20, 20))
            draw.line([(x, y - 34 * scale), (x, y + 34 * scale)], fill=(20, 20, 20), width=line_w)
    cx = (a[0] + b[0]) / 2
    cy = (a[1] + b[1]) / 2
    if vertical:
      temp = Image.new("RGBA", (180 * scale, 60 * scale), (255, 255, 255, 0))
      td = ImageDraw.Draw(temp)
      td.text((90 * scale, 30 * scale), label, fill=(20, 20, 20), font=text_font, anchor="mm")
      temp = temp.rotate(90, expand=True)
      draw.bitmap((round(cx - temp.width / 2), round(cy - temp.height / 2)), temp, fill=None)
    else:
      draw.text((cx, cy - 22 * scale), label, fill=(20, 20, 20), font=text_font, anchor="mm")


def draw_texture(draw, x, y, w, h, scale=1):
    dot = max(1, int(1.2 * scale))
    for row in range(0, int(h), int(10 * scale)):
        for col in range(0, int(w), int(14 * scale)):
            px = x + col + (row // int(10 * scale) % 2) * int(5 * scale)
            py = y + row
            draw.ellipse((px - dot, py - dot, px + dot, py + dot), fill=(80, 80, 80))


def label(draw, x, y, text, scale=1):
    label_font = font(int(31 * scale))
    draw.text((x, y), text, fill=(20, 20, 20), font=label_font, anchor="mm")
    draw.line([(x - 68 * scale, y + 18 * scale), (x + 68 * scale, y + 18 * scale)], fill=(20, 20, 20), width=max(1, int(2 * scale)))


def draw_technical_png():
    scale = 2
    image = Image.new("RGB", (1500 * scale, 1120 * scale), "white")
    draw = ImageDraw.Draw(image)
    line_w = 3 * scale
    fill = (255, 255, 255)

    def tr(points, ox, oy):
        return [(round((x + ox) * scale), round((y + oy) * scale)) for x, y in points]

    def curve(points, ox, oy, width=line_w):
        draw_curve(draw, tr(points, ox, oy), width)

    def poly(points, ox, oy, fill_color=fill, width=line_w):
        draw_poly(draw, tr(points, ox, oy), width, fill_color)

    # Front
    ox, oy = 80, 55
    poly([(138, 226), (286, 202), (436, 226), (430, 300), (286, 326), (142, 300)], ox, oy)
    poly([(178, 54), (286, 82), (432, 54), (440, 232), (286, 214), (136, 232)], ox, oy)
    poly([(112, 120), (92, 302), (148, 326), (142, 318), (112, 120)], ox, oy, (248, 248, 248))
    poly([(488, 120), (510, 302), (454, 326), (464, 318), (488, 120)], ox, oy, (248, 248, 248))
    curve(q((125,165),(145,70),(180,50)) + q((180,50),(286,83),(430,50)) + q((430,50),(466,70),(488,165)), ox, oy)
    curve(q((128,420),(270,362),(412,420)), ox, oy, 2 * scale)
    curve(q((116,318),(286,368),(456,318)), ox, oy)
    draw.line(tr([(150,338),(122,455),(138,405),(474,405),(456,338),(490,455)], ox, oy), fill=(20,20,20), width=line_w, joint="curve")
    draw_texture(draw, (ox + 100) * scale, (oy + 125) * scale, 54 * scale, 190 * scale, scale)
    draw_texture(draw, (ox + 452) * scale, (oy + 125) * scale, 54 * scale, 190 * scale, scale)

    # Side
    ox, oy = 770, 55
    curve(q((95,442),(138,260),(184,150)) + q((184,150),(274,60),(400,114)) + q((400,114),(426,176),(432,230)), ox, oy)
    poly([(148,246),(398,224),(540,280),(475,330),(160,326),(120,285)], ox, oy)
    poly([(136,318),(250,374),(480,330),(464,384),(284,418),(132,356)], ox, oy, (248,248,248))
    curve(q((145,280),(286,236),(510,278)), ox, oy, 2 * scale)
    draw.line(tr([(152,390),(110,506),(160,426),(498,432),(464,384),(518,504)], ox, oy), fill=(20,20,20), width=line_w, joint="curve")
    curve(q((404,112),(468,78),(482,168)) + q((482,168),(484,235),(454,302)), ox, oy, 2 * scale)
    draw_texture(draw, (ox + 150) * scale, (oy + 315) * scale, 305 * scale, 80 * scale, scale)

    # Top
    ox, oy = 80, 560
    poly([(96,116),(286,28),(500,116),(520,176),(440,210),(400,406),(286,442),(172,406),(132,210),(52,176)], ox, oy)
    curve(q((128,178),(286,110),(472,178)), ox, oy)
    curve(q((130,206),(286,260),(440,206)), ox, oy, 2 * scale)
    curve(q((172,408),(286,446),(400,408)), ox, oy)
    draw_texture(draw, (ox + 82) * scale, (oy + 96) * scale, 420 * scale, 75 * scale, scale)

    # Back
    ox, oy = 770, 560
    poly([(138,80),(286,36),(436,80),(474,306),(430,340),(286,358),(142,340),(98,306)], ox, oy, (248,248,248))
    draw.line(tr([(286,66),(286,340),(142,230),(430,230),(142,340),(130,462),(142,402),(448,402),(430,342),(446,462)], ox, oy), fill=(20,20,20), width=line_w, joint="curve")
    draw_texture(draw, (ox + 124) * scale, (oy + 90) * scale, 326 * scale, 248 * scale, scale)

    # Dimensions and labels
    draw_dim(draw, (170*scale, 512*scale), (540*scale, 512*scale), "800", scale=scale)
    draw_dim(draw, (54*scale, 82*scale), (54*scale, 410*scale), "760", vertical=True, scale=scale)
    draw_dim(draw, (812*scale, 512*scale), (1240*scale, 512*scale), "900", scale=scale)
    draw_dim(draw, (710*scale, 260*scale), (710*scale, 414*scale), "420", vertical=True, scale=scale)
    draw_dim(draw, (1340*scale, 82*scale), (1340*scale, 410*scale), "760", vertical=True, scale=scale)
    draw_dim(draw, (170*scale, 980*scale), (540*scale, 980*scale), "800", scale=scale)
    draw_dim(draw, (54*scale, 612*scale), (54*scale, 892*scale), "900", vertical=True, scale=scale)
    draw_dim(draw, (846*scale, 980*scale), (1212*scale, 980*scale), "800", scale=scale)
    draw_dim(draw, (1340*scale, 612*scale), (1340*scale, 892*scale), "760", vertical=True, scale=scale)

    label(draw, 300*scale, 550*scale, "MẶT ĐỨNG", scale)
    label(draw, 990*scale, 550*scale, "MẶT BÊN", scale)
    label(draw, 300*scale, 1030*scale, "MẶT BẰNG", scale)
    label(draw, 990*scale, 1030*scale, "MẶT SAU", scale)

    output = OUT_DIR / "LF-09-technical-sheet.png"
    image = image.resize((1500, 1120), Image.Resampling.LANCZOS)
    image.save(output)
    return output


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cutout, bbox, threshold = remove_background()
    svg_path = OUT_DIR / "LF-09-technical-views.svg"
    svg_path.write_text(technical_svg(), encoding="utf-8")
    png_path = draw_technical_png()
    json_path, csv_path = write_spec()
    print(json.dumps({
        "cutout": str(cutout),
        "technicalSvg": str(svg_path),
        "technicalPng": str(png_path),
        "specJson": str(json_path),
        "specCsv": str(csv_path),
        "detectedBBox": bbox,
        "threshold": round(threshold, 2),
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
