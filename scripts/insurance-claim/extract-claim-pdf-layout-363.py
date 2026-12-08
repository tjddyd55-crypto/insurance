#!/usr/bin/env python3
"""
Issue #363 — 분리 PDF에서 칸·체크·라벨 후보 좌표 추출 (pdfplumber, repo 커밋).
출력: stdout JSON (pt, 좌하단 원점). QA 원본은 /workspace/t907-qa/pdf/split.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

import pdfplumber

SPLIT_DIR = Path("/workspace/t907-qa/pdf/split")
ORIG_DIR = Path("/workspace/t907-qa/pdf/orig")


def to_pdf_y(page_height: float, top: float) -> float:
    return round(page_height - top, 2)


def rect_lines_to_boxes(lines, page_h: float, min_w=8, min_h=8):
    """수평·수직 선 세그먼트에서 작은 사각형 후보를 근사 (간이)."""
    horiz = [l for l in lines if abs(l["height"]) < 0.5 and l["width"] > min_w]
    vert = [l for l in lines if abs(l["width"]) < 0.5 and l["height"] > min_h]
    boxes = []
    for h in horiz[:400]:
        y_top = h["top"]
        y_bot = h["bottom"]
        x0, x1 = h["x0"], h["x1"]
        for v in vert[:400]:
            if v["x0"] < x0 or v["x0"] > x1:
                continue
            if v["top"] > y_top + 2 or v["bottom"] < y_bot - 2:
                continue
            w = min(x1 - v["x0"], 40)
            ht = min(y_bot - y_top, 40)
            if w < min_w or ht < min_h:
                continue
            cx = v["x0"] + w / 2
            cy = to_pdf_y(page_h, y_top + ht / 2)
            boxes.append({"x": round(cx, 2), "y": cy, "w": round(w, 2), "h": round(ht, 2)})
    return boxes


def find_text(chars, pattern: str):
    text = "".join(c["text"] for c in chars)
    matches = []
    for m in re.finditer(pattern, text):
        idx = m.start()
        acc = 0
        for c in chars:
            if acc == idx:
                matches.append(c)
                break
            acc += len(c["text"])
    return matches


def page_text_hash(chars) -> str:
    payload = "|".join(
        f"{c.get('text','')}:{round(c['top'],1)}:{round(c['x0'],1)}"
        for c in sorted(chars, key=lambda x: (round(x["top"], 1), round(x["x0"], 1)))
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def analyze_pdf(path: Path, label: str):
    with pdfplumber.open(path) as pdf:
        pages_out = []
        for pi, page in enumerate(pdf.pages):
            ph = float(page.height)
            chars = page.chars or []
            lines = page.lines or []
            rects = page.rects or []
            agree_hits = []
            buf = ""
            for i, c in enumerate(chars):
                buf += c["text"]
                if "동의함" in buf or "동의하지" in buf:
                    agree_hits.append(
                        {
                            "text": c["text"],
                            "x0": c["x0"],
                            "top": c["top"],
                            "x_pdf": round(c["x0"], 2),
                            "y_pdf": to_pdf_y(ph, c["top"]),
                        }
                    )
                    buf = buf[-8:]
            small_rects = [
                {
                    "x0": r["x0"],
                    "top": r["top"],
                    "w": r["width"],
                    "h": r["height"],
                    "x_center": round(r["x0"] + r["width"] / 2, 2),
                    "y_pdf_center": to_pdf_y(ph, r["top"] + r["height"] / 2),
                }
                for r in rects
                if 6 <= r["width"] <= 24 and 6 <= r["height"] <= 24
            ][:200]
            pages_out.append(
                {
                    "pageIndex": pi,
                    "widthPt": round(float(page.width), 2),
                    "heightPt": ph,
                    "textContentHash": page_text_hash(chars),
                    "charCount": len(chars),
                    "lineCount": len(lines),
                    "smallRects": small_rects,
                    "agreeLabelSamples": agree_hits[:20],
                }
            )
        file_bytes = path.read_bytes()
        return {
            "label": label,
            "path": str(path),
            "byteLength": len(file_bytes),
            "sha256": hashlib.sha256(file_bytes).hexdigest(),
            "pageCount": len(pdf.pages),
            "pages": pages_out,
        }


def main():
    targets = [
        ("hyundai-marine", "claim_form", SPLIT_DIR / "hyundai_claim_form_p1.pdf"),
        ("hyundai-marine", "consent_form", SPLIT_DIR / "hyundai_consent_p2-5.pdf"),
        ("meritz-fire", "claim_form", SPLIT_DIR / "meritz_claim_form_p1.pdf"),
        ("meritz-fire", "consent_form", SPLIT_DIR / "meritz_consent_p2-4.pdf"),
    ]
    orig = {
        "hyundai-marine": ORIG_DIR / "hyundai_claim.pdf",
        "meritz-fire": ORIG_DIR / "meritz_claim.pdf",
    }
    out = {"documents": [], "originals": {}}
    for company, doc_type, p in targets:
        if not p.is_file():
            print(f"missing {p}", file=sys.stderr)
            sys.exit(1)
        out["documents"].append({**analyze_pdf(p, f"{company}.{doc_type}"), "companyKey": company, "documentType": doc_type})
    for key, p in orig.items():
        b = p.read_bytes()
        with pdfplumber.open(p) as pdf:
            pages_meta = [
                {
                    "index": i,
                    "widthPt": round(float(pg.width), 2),
                    "heightPt": round(float(pg.height), 2),
                    "textContentHash": page_text_hash(pg.chars or []),
                }
                for i, pg in enumerate(pdf.pages)
            ]
        out["originals"][key] = {
            "sha256": hashlib.sha256(b).hexdigest(),
            "byteLength": len(b),
            "pageCount": len(pages_meta),
            "pages": pages_meta,
        }
    json.dump(out, sys.stdout, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()