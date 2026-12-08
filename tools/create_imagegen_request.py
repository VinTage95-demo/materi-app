from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "output" / "armchair-example"
SPEC_PATH = OUT_DIR / "LF-09-spec.json"
REQUEST_PATH = OUT_DIR / "LF-09-imagegen-request.json"


def build_prompt(spec: dict) -> str:
    return "\n".join(
        [
            "Create a clean black-and-white furniture technical drawing sheet from the provided product reference image.",
            'Output four orthographic views on one white sheet: front view labeled "MẶT ĐỨNG", side view labeled "MẶT BÊN", top view labeled "MẶT BẰNG", rear view labeled "MẶT SAU".',
            "Use precise thin black line art, production technical sketch style, visible cushion contours, material texture/hatching, legs, frame, and rear construction details.",
            f"Use confirmed dimensions: {spec.get('overallSize', 'unconfirmed')}.",
            (
                "Use secondary standards: "
                f"{spec.get('seatHeight', '')}; {spec.get('seatDepth', '')}; "
                f"clear sitting width {spec.get('innerSeatWidth', '')}; "
                f"arm support {spec.get('armHeight', '')}; "
                f"back rest {spec.get('backRestHeight', '')}."
            ),
            f"Object recipe: {spec.get('objectRecipe', '')}.",
            f"Materials/finish notes: {spec.get('materials', '')}; {spec.get('finish', '')}.",
            "Keep labels and dimensions clean and legible. Do not produce a perspective render, UI screenshot, colored design, marketing text, or decorative background.",
        ]
    )


def main() -> None:
    spec = json.loads(SPEC_PATH.read_text(encoding="utf-8"))
    request = {
        "version": 1,
        "kind": "fur-technical-sheet-imagegen-request",
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "status": "ready_for_codex_imagegen",
        "referenceImage": {
            "name": spec.get("referenceImage"),
            "note": "Use this local reference image with ImageGen or the future backend Images API.",
        },
        "outputExpectation": {
            "format": "png",
            "views": ["MẶT ĐỨNG", "MẶT BÊN", "MẶT BẰNG", "MẶT SAU"],
            "style": "clean black-and-white furniture production technical drawing sheet",
            "benchmark": "output/armchair-example/LF-09-ai-technical-sheet-target.png",
        },
        "spec": spec,
        "prompt": build_prompt(spec),
    }
    REQUEST_PATH.write_text(json.dumps(request, ensure_ascii=False, indent=2), encoding="utf-8")
    print(REQUEST_PATH)


if __name__ == "__main__":
    main()
