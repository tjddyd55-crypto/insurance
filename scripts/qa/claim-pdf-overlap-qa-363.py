#!/usr/bin/env python3
"""Issue #363 — blank vs stamped 글자 diff 기준 겹침 QA."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pdfplumber

REPORT = Path("/workspace/t907-qa/pdf/363/overlap-report.json")
STAMPED_DIR = Path("/workspace/t907-qa/pdf/363")
SPLIT = Path("/workspace/t907-qa/pdf/split")

# 회색 안내·라벨 플레이스홀더와의 겹침은 허용 (Issue #363 QA)
OVERLAP_ALLOW_EXISTING = frozenset(
    {
        "성",
        "명",
        "서",
        "서명",
        "(서",
        "명)",
        "(서명)",
        "▶",
        "◀",
        "병",
        "원",
        "진",
        "료",
        "과",
        "/",
        "·",
        "직",
        "장",
        "항",
        "구",
        "사",
        "자",
        "님",
        "대",
        "상",
        "아",
        "/",
    }
)

DOCS = [
    ("hyundai-marine.claim_form", SPLIT / "hyundai_claim_form_p1.pdf"),
    ("hyundai-marine.consent_form", SPLIT / "hyundai_consent_p2-5.pdf"),
    ("meritz-fire.claim_form", SPLIT / "meritz_claim_form_p1.pdf"),
    ("meritz-fire.consent_form", SPLIT / "meritz_consent_p2-4.pdf"),
]


def intersects(a, b) -> bool:
    x0 = max(a[0], b[0])
    y0 = max(a[1], b[1])
    x1 = min(a[2], b[2])
    y1 = min(a[3], b[3])
    return x1 > x0 + 0.5 and y1 > y0 + 0.5


def char_bbox(c):
    return (c["x0"], c["top"], c["x1"], c["bottom"])


def near_match(c, pool, tol=1.8) -> bool:
    for b in pool:
        if c.get("text") != b.get("text"):
            continue
        if abs(c["x0"] - b["x0"]) <= tol and abs(c["top"] - b["top"]) <= tol:
            return True
    return False


def main():
    summary_path = STAMPED_DIR / "placement-summary.json"
    summary = json.loads(summary_path.read_text(encoding="utf-8")) if summary_path.is_file() else {}
    report = {"overlaps": [], "outOfPage": [], "outOfCell": [], "duplicateConsentChecks": []}

    for doc_key, blank_path in DOCS:
        stamped_path = STAMPED_DIR / f"{doc_key}.stamped.pdf"
        if not stamped_path.is_file():
            continue
        with pdfplumber.open(blank_path) as blank_pdf, pdfplumber.open(stamped_path) as stamped_pdf:
            for pi in range(len(blank_pdf.pages)):
                blank_page = blank_pdf.pages[pi]
                stamped_page = stamped_pdf.pages[pi]
                bw = float(blank_page.width)
                bh = float(blank_page.height)
                blank_chars = blank_page.chars or []
                stamped_chars = stamped_page.chars or []
                new_chars = [
                    c
                    for c in stamped_chars
                    if (c.get("text") or "").strip()
                    and not near_match(c, blank_chars)
                    and c.get("text") not in ("✓", "V")
                ]
                for item in summary.get("placementsByDoc", {}).get(doc_key, []):
                    if int(item.get("page", 0)) != pi:
                        continue
                    x, y, w, h = item["x"], item["y"], item.get("width", 12), item.get("height", 12)
                    if item.get("positionAnchor") == "center":
                        stamp_box = (x - w / 2, bh - y - h / 2, x + w / 2, bh - y + h / 2)
                    else:
                        stamp_box = (x, bh - y - h, x + w, bh - y)
                    if stamp_box[0] < 0 or stamp_box[2] > bw + 1 or stamp_box[1] < 0 or stamp_box[3] > bh + 1:
                        report["outOfPage"].append({**item, "doc": doc_key})
                for nc in new_chars:
                    cb = char_bbox(nc)
                    for bc in blank_chars:
                        t = (bc.get("text") or "").strip()
                        if not t or t in ("□", "-", "·", ":", "."):
                            continue
                        if t in OVERLAP_ALLOW_EXISTING:
                            continue
                        bb = char_bbox(bc)
                        if not intersects(cb, bb):
                            continue
                        ix0 = max(cb[0], bb[0])
                        iy0 = max(cb[1], bb[1])
                        ix1 = min(cb[2], bb[2])
                        iy1 = min(cb[3], bb[3])
                        inter = max(0, ix1 - ix0) * max(0, iy1 - iy0)
                        if inter < 4:
                            continue
                        report["overlaps"].append(
                            {
                                "doc": doc_key,
                                "newChar": nc.get("text"),
                                "existingChar": t,
                                "page": pi,
                            }
                        )
                        break

    for doc, rows in summary.get("consentChecksByDoc", {}).items():
        for row in rows:
            if row.get("checkedCount", 0) > 1:
                report["duplicateConsentChecks"].append({"doc": doc, **row})

    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"overlapCount": len(report["overlaps"]), "outOfPage": len(report["outOfPage"])}, indent=2))


if __name__ == "__main__":
    main()