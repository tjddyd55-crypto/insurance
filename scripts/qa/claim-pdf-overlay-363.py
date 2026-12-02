#!/usr/bin/env python3
"""Issue #363 v3 — placement 박스 오버레이 PNG."""
from __future__ import annotations

import json
from pathlib import Path

import fitz

OUT = Path("/workspace/t907-qa/pdf/363/v5")
SUMMARY = Path("/workspace/t907-qa/pdf/363/placement-summary.json")
SPLIT = Path("/workspace/t907-qa/pdf/split")
SPLIT_MAP = {
    "hyundai-marine.claim_form": SPLIT / "hyundai_claim_form_p1.pdf",
    "hyundai-marine.consent_form": SPLIT / "hyundai_consent_p2-5.pdf",
    "meritz-fire.claim_form": SPLIT / "meritz_claim_form_p1.pdf",
    "meritz-fire.consent_form": SPLIT / "meritz_consent_p2-4.pdf",
}


def short_key(field_key: str) -> str:
    return field_key.replace("claim_", "c_").replace("payment_", "p_").replace("consent_", "cs_")[-18:]


def main():
    if not SUMMARY.is_file():
        raise SystemExit("placement-summary missing")
    summary = json.loads(SUMMARY.read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    for doc_key in summary.get("placementsByDoc", {}):
        blank = SPLIT_MAP.get(doc_key)
        if not blank or not blank.is_file():
            continue
        doc = fitz.open(blank)
        by_page: dict[int, list] = {}
        for item in summary["placementsByDoc"][doc_key]:
            by_page.setdefault(int(item.get("page", 0)), []).append(item)
        for pi, items in by_page.items():
            if pi >= doc.page_count:
                continue
            page = doc[pi]
            for item in items:
                x, y, w, h = item["x"], item["y"], item.get("width", 12), item.get("height", 12)
                if item.get("positionAnchor") == "center":
                    rect = fitz.Rect(x - w / 2, y - h / 2, x + w / 2, y + h / 2)
                else:
                    rect = fitz.Rect(x, y - h, x + w, y)
                page.draw_rect(rect, color=(1, 0, 0), width=0.6)
                page.insert_text((rect.x0 + 1, rect.y0 + 8), short_key(item["fieldKey"]), fontsize=5, color=(0.8, 0, 0))
            pix = page.get_pixmap(matrix=fitz.Matrix(150 / 72, 150 / 72), alpha=False)
            out_path = OUT / f"{doc_key}-{pi + 1}-overlay.png"
            pix.save(str(out_path))
        doc.close()


if __name__ == "__main__":
    main()