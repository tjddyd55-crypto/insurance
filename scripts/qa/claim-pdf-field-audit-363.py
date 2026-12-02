#!/usr/bin/env python3
"""Issue #363 v3 — placement이 빈 셀(원본 인쇄 글자 없음) 안에 있는지 검사."""
from __future__ import annotations

import json
from pathlib import Path

import pdfplumber

OUT = Path("/workspace/t907-qa/pdf/363/v3")
SUMMARY = Path("/workspace/t907-qa/pdf/363/placement-summary.json")
SPLIT = Path("/workspace/t907-qa/pdf/split")
AUDIT_PATH = OUT / "field-audit.json"

DOCS = {
    "hyundai-marine.claim_form": SPLIT / "hyundai_claim_form_p1.pdf",
    "hyundai-marine.consent_form": SPLIT / "hyundai_consent_p2-5.pdf",
    "meritz-fire.claim_form": SPLIT / "meritz_claim_form_p1.pdf",
    "meritz-fire.consent_form": SPLIT / "meritz_consent_p2-4.pdf",
}


def stamp_box(item, page_h: float) -> tuple[float, float, float, float]:
    x, y, w, h = item["x"], item["y"], item.get("width", 12), item.get("height", 12)
    if item.get("positionAnchor") == "center":
        return (x - w / 2, page_h - y - h / 2, x + w / 2, page_h - y + h / 2)
    return (x, page_h - y - h, x + w, page_h - y)


def intersects(a, b) -> bool:
    x0 = max(a[0], b[0])
    y0 = max(a[1], b[1])
    x1 = min(a[2], b[2])
    y1 = min(a[3], b[3])
    return x1 > x0 + 0.5 and y1 > y0 + 0.5


def main():
    if not SUMMARY.is_file():
        raise SystemExit(f"missing {SUMMARY}")
    summary = json.loads(SUMMARY.read_text(encoding="utf-8"))
    rows = []
    for doc_key, blank_path in DOCS.items():
        if not blank_path.is_file():
            continue
        with pdfplumber.open(blank_path) as pdf:
            for item in summary.get("placementsByDoc", {}).get(doc_key, []):
                if item.get("kind") == "checkbox":
                    rows.append(
                        {
                            "fieldKey": item["fieldKey"],
                            "page": item.get("page", 0),
                            "ok": True,
                            "reason": "checkbox_skip",
                        }
                    )
                    continue
                if item.get("kind") == "signature":
                    rows.append(
                        {"fieldKey": item["fieldKey"], "page": item.get("page", 0), "ok": True, "reason": "signature_skip"}
                    )
                    continue
                pi = int(item.get("page", 0))
                if pi >= len(pdf.pages):
                    rows.append(
                        {"fieldKey": item["fieldKey"], "page": pi, "ok": False, "reason": "page_out_of_range"}
                    )
                    continue
                page = pdf.pages[pi]
                ph = float(page.height)
                box = stamp_box(item, ph)
                chars = page.chars or []
                overlap = []
                for c in chars:
                    t = (c.get("text") or "").strip()
                    if not t or t in ("□", "·", ":", ".", "-", "▶", "◀", "V"):
                        continue
                    cb = (c["x0"], c["top"], c["x1"], c["bottom"])
                    if intersects(box, cb):
                        overlap.append(t)
                ok = len(overlap) == 0
                rows.append(
                    {
                        "fieldKey": item["fieldKey"],
                        "page": pi,
                        "ok": ok,
                        "reason": "ok" if ok else f"overlap_printed:{''.join(overlap[:8])}",
                    }
                )
    OUT.mkdir(parents=True, exist_ok=True)
    AUDIT_PATH.write_text(json.dumps({"items": rows}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    bad = [r for r in rows if not r["ok"]]
    print(json.dumps({"total": len(rows), "fail": len(bad)}, ensure_ascii=False))


if __name__ == "__main__":
    main()