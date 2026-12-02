#!/usr/bin/env python3
"""
Issue #363 — split PDF에서 pdfplumber로 필드 placement 좌표 산출 (pt, PDF 좌하단).
출력: stdout JSON { "hyundai-marine.claim_form": { fieldKey: fieldPartial }, ... }
QA 원본: /workspace/t907-qa/pdf/split (repo 미포함)
"""
from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pdfplumber

SPLIT = Path("/workspace/t907-qa/pdf/split")
ORIG = Path("/workspace/t907-qa/pdf/orig")
MARGIN = 3
FONT = 11
CHK_SIZE = 11


def pdf_y_bottom(page_h: float, plumber_bottom: float) -> float:
    return round(page_h - plumber_bottom, 2)


def merge_axis(values: list[float], tol: float = 1.5) -> list[float]:
    values = sorted(values)
    out: list[float] = []
    for v in values:
        if not out or abs(v - out[-1]) > tol:
            out.append(v)
        else:
            out[-1] = (out[-1] + v) / 2
    return out


@dataclass
class Cell:
    x0: float
    x1: float
    top: float
    bottom: float

    def width(self) -> float:
        return self.x1 - self.x0

    def height(self) -> float:
        return self.bottom - self.top


def line_grid_cells(page) -> list[Cell]:
    h_tops = []
    v_xs = []
    for ln in page.lines + (page.curves or []):
        if abs(ln.get("height", 0)) < 0.6 and ln.get("width", 0) > 24:
            h_tops.append(ln["top"])
        if abs(ln.get("width", 0)) < 0.6 and ln.get("height", 0) > 8:
            v_xs.append(ln["x0"])
    ys = merge_axis(h_tops)
    xs = merge_axis(v_xs)
    cells: list[Cell] = []
    for i in range(len(ys) - 1):
        for j in range(len(xs) - 1):
            c = Cell(xs[j], xs[j + 1], ys[i], ys[i + 1])
            if c.width() >= 20 and c.height() >= 8:
                cells.append(c)
    return cells


def words_in_cell(words, cell: Cell, pad: float = 1.0) -> list[dict]:
    return [
        w
        for w in words
        if cell.x0 - pad <= w["x0"] < cell.x1 + pad and cell.top - pad <= w["top"] < cell.bottom + pad
    ]


def cell_text_placement(page_h: float, cell: Cell, page: int = 0) -> dict:
    h = cell.height()
    return {
        "page": page,
        "x": round(cell.x0 + MARGIN, 2),
        "y": pdf_y_bottom(page_h, cell.bottom),
        "width": round(max(12, cell.width() - MARGIN * 2), 2),
        "height": round(h, 2),
        "fontSize": FONT,
        "align": "left",
    }


def find_cell_right_of_label(words, cells: list[Cell], label: str, row_hint: str | None = None) -> Cell | None:
    label_words = [w for w in words if label in w["text"]]
    if not label_words:
        return None
    lw = label_words[0]
    label_cells = [c for c in cells if words_in_cell(words, c) and any(label in w["text"] for w in words_in_cell(words, c))]
    if not label_cells and row_hint:
        hint = [w for w in words if row_hint in w["text"]]
        if hint:
            row_top = hint[0]["top"]
            row_cells = [c for c in cells if c.top - 2 <= row_top < c.bottom + 2]
            label_cells = [c for c in row_cells if any(label in w["text"] for w in words_in_cell(words, c))]
    if not label_cells:
        row_cells = [c for c in cells if c.top - 3 <= lw["top"] < c.bottom + 3]
        label_cells = [c for c in row_cells if lw["x0"] >= c.x0 - 2]
    if not label_cells:
        return None
    lc = sorted(label_cells, key=lambda c: c.x0)[0]
    same_row = [c for c in cells if abs(c.top - lc.top) < 1 and c.x0 > lc.x1 - 2]
    if not same_row:
        same_row = [c for c in cells if abs(c.top - lc.top) < 1 and c.x0 >= lc.x1 - 5]
    if not same_row:
        return None
    return sorted(same_row, key=lambda c: c.x0)[0]


def checkbox_chars(page) -> list[dict]:
    ph = float(page.height)
    out = []
    for c in page.chars or []:
        if c.get("text") == "□":
            out.append(
                {
                    "x": round(c["x0"], 2),
                    "y": pdf_y_bottom(ph, c["bottom"]),
                    "width": round(max(8, c["width"]), 2),
                    "height": round(max(8, c["height"]), 2),
                    "top": c["top"],
                    "x0": c["x0"],
                }
            )
    return out


def chk_placement(page_i: int, box: dict, checked_value: str) -> dict:
    return {
        "page": page_i,
        "x": box["x"],
        "y": box["y"],
        "width": CHK_SIZE,
        "height": CHK_SIZE,
        "fontSize": 10,
        "align": "center",
        "checkedValue": checked_value,
        "checkboxStyle": "check",
    }


def find_checkbox_near(page, words, pattern: str, value: str, page_i: int = 0) -> dict | None:
    boxes = checkbox_chars(page)
    hits = [w for w in words if pattern in w["text"]]
    if not hits:
        return None
    w = hits[0]
    best = None
    best_d = 1e9
    for b in boxes:
        if b["x0"] > w["x0"]:
            continue
        if abs(b["top"] - w["top"]) > 6:
            continue
        d = w["x0"] - b["x0"]
        if 0 < d < best_d:
            best_d = d
            best = b
    if not best:
        return None
    return chk_placement(page_i, best, value)


def digit_rects_in_band(page, top0: float, top1: float) -> list[dict]:
    ph = float(page.height)
    rects = []
    for r in page.rects or []:
        if not (4 <= r["width"] <= 18 and 8 <= r["height"] <= 24):
            continue
        if top0 <= r["top"] <= top1:
            rects.append(
                {
                    "x": round(r["x0"] + r["width"] / 2, 2),
                    "y": round(ph - (r["top"] + r["height"] / 2), 2),
                    "page": 0,
                    "width": 14,
                    "height": 16,
                    "fontSize": FONT,
                    "align": "center",
                    "positionAnchor": "center",
                }
            )
    return sorted(rects, key=lambda x: x["x"])


def row_cells(cells: list[Cell], anchor_word: dict) -> list[Cell]:
    return sorted(
        [c for c in cells if c.top - 2 <= anchor_word["top"] < c.bottom + 2],
        key=lambda c: c.x0,
    )


def pick_cell_by_x_band(row_cells: list[Cell], x_min: float, x_max: float) -> Cell | None:
    for c in row_cells:
        if x_min <= c.x0 <= x_max:
            return c
    return None


def anchor_word(words: list[dict], text: str) -> dict | None:
    hits = [w for w in words if text in w["text"]]
    if not hits:
        return None
  # prefer first occurrence for section labels, last for duplicates
    if text in ("피보험자", "계약자"):
        return hits[0]
    return hits[0]


def build_digit_field(placements: list[dict], digit_count: int) -> dict:
    for i, p in enumerate(placements[:digit_count]):
        p["charIndex"] = i
    return {
        "placements": placements[:digit_count],
        "textOutput": {
            "mode": "digits",
            "digitCount": digit_count,
            "valueKind": "digits_only",
            "digitAlign": "left",
        },
    }


def hyundai_claim_coords() -> dict[str, Any]:
    path = SPLIT / "hyundai_claim_form_p1.pdf"
    out: dict[str, Any] = {}
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        ph = float(page.height)
        words = page.extract_words()
        cells = line_grid_cells(page)
        boxes = checkbox_chars(page)

        def put_text(key: str, cell: Cell | None):
            if cell:
                out[key] = {"placements": [cell_text_placement(ph, cell)]}

        def put_row_name(row_key: str, cell: Cell | None):
            put_text(row_key, cell)

        aw = anchor_word(words, "피보험자")
        if aw:
            rc = row_cells(cells, aw)
            put_row_name("insured_name", pick_cell_by_x_band(rc, 126, 188))
            ssn_cells = [c for c in rc if 250 <= c.x0 < 400]
            if ssn_cells:
                ssn_cell = max(ssn_cells, key=lambda c: c.width())
                first = ssn_cell.x0 + 5
                last = min(ssn_cell.x1 - 5, first + 12 * 16.5)
                step = (last - first) / 12
                plist = []
                for i in range(13):
                    extra = 8 if i > 5 else 0
                    plist.append(
                        {
                            "page": 0,
                            "x": round(first + step * i + extra, 2),
                            "y": pdf_y_bottom(ph, ssn_cell.bottom - 6),
                            "width": 14,
                            "height": 16,
                            "fontSize": FONT,
                            "align": "center",
                            "positionAnchor": "center",
                            "charIndex": i,
                        }
                    )
                out["insured_ssn"] = build_digit_field(plist, 13)

        jw = anchor_word(words, "직장/직무") or anchor_word(words, "직장")
        if jw:
            rc = row_cells(cells, jw)
            put_text("insured_job", pick_cell_by_x_band(rc, 126, 188) or pick_cell_by_x_band(rc, 84, 122))

        cw = anchor_word(words, "계약자")
        if cw:
            rc = row_cells(cells, cw)
            put_row_name("contractor_name", pick_cell_by_x_band(rc, 126, 188))
            ssn_cells = [c for c in rc if 250 <= c.x0 < 400]
            if ssn_cells:
                ssn_cell = max(ssn_cells, key=lambda c: c.width())
                first = ssn_cell.x0 + 5
                last = min(ssn_cell.x1 - 5, first + 12 * 16.5)
                step = (last - first) / 12
                plist = []
                for i in range(13):
                    extra = 8 if i > 5 else 0
                    plist.append(
                        {
                            "page": 0,
                            "x": round(first + step * i + extra, 2),
                            "y": pdf_y_bottom(ph, ssn_cell.bottom - 6),
                            "width": 14,
                            "height": 16,
                            "fontSize": FONT,
                            "align": "center",
                            "positionAnchor": "center",
                            "charIndex": i,
                        }
                    )
                out["contractor_ssn"] = build_digit_field(plist, 13)

        nw = next((w for w in words if w["text"] == "연락처" and w["top"] > 280), None) or next(
            (w for w in words if "안내대상" in w["text"] or w["text"] == "성명" and 280 < w["top"] < 310),
            None,
        )
        if nw:
            rc = row_cells(cells, nw)
            put_text("claim_notify_name", pick_cell_by_x_band(rc, 126, 200))
            phone_cell = pick_cell_by_x_band(rc, 210, 270) or pick_cell_by_x_band(rc, 200, 320)
            if phone_cell:
                seg_w = phone_cell.width() / 3
                base_y = pdf_y_bottom(ph, phone_cell.bottom)
                out["claim_notify_phone"] = {
                    "placements": [
                        {
                            "page": 0,
                            "x": round(phone_cell.x0 + 2, 2),
                            "y": base_y,
                            "width": round(seg_w - 4, 2),
                            "height": round(phone_cell.height(), 2),
                            "fontSize": FONT,
                            "align": "center",
                            "sliceStart": 0,
                            "sliceEnd": 3,
                        },
                        {
                            "page": 0,
                            "x": round(phone_cell.x0 + seg_w, 2),
                            "y": base_y,
                            "width": round(seg_w - 4, 2),
                            "height": round(phone_cell.height(), 2),
                            "fontSize": FONT,
                            "align": "center",
                            "sliceStart": 3,
                            "sliceEnd": 7,
                        },
                        {
                            "page": 0,
                            "x": round(phone_cell.x0 + seg_w * 2, 2),
                            "y": base_y,
                            "width": round(seg_w - 4, 2),
                            "height": round(phone_cell.height(), 2),
                            "fontSize": FONT,
                            "align": "center",
                            "sliceStart": 7,
                            "sliceEnd": 11,
                        },
                    ],
                    "textOutput": {
                        "mode": "segments",
                        "valueKind": "digits_only",
                        "segments": [
                            {"sliceStart": 0, "sliceEnd": 3},
                            {"sliceStart": 3, "sliceEnd": 7},
                            {"sliceStart": 7, "sliceEnd": 11},
                        ],
                    },
                }

        hyundai_chk = [
            ("claim_medical_aid_yes", 285.5, 583.5, "yes"),
            ("claim_medical_aid_no", 325.8, 583.5, "no"),
            ("claim_group_insurance_yes", 467.1, 583.5, "yes"),
            ("claim_group_insurance_no", 507.5, 583.5, "no"),
            ("claim_notify_target_insured", 131.6, 515.7, "insured"),
            ("claim_notify_target_contractor", 208.1, 515.7, "contractor"),
            ("claim_notify_channel_sms", 130.8, 492.6, "sms"),
            ("claim_notify_channel_phone", 177.6, 492.6, "phone"),
            ("claim_notify_channel_mail", 224.5, 492.6, "mail"),
            ("claim_notify_channel_email", 271.7, 492.6, "email"),
            ("claim_planner_sms_yes", 488.8, 474.6, "yes"),
            ("claim_planner_sms_no", 525.1, 474.6, "no"),
            ("claim_intake_new", 388.4, 432.2, "new"),
            ("claim_intake_additional", 450.6, 432.2, "additional"),
            ("claim_type_disease", 91.9, 409.6, "disease"),
            ("claim_type_injury", 169.5, 409.6, "injury"),
            ("claim_type_traffic", 247.0, 409.6, "traffic"),
            ("claim_treatment_inpatient", 388.4, 409.6, "inpatient"),
            ("claim_treatment_outpatient", 451.2, 409.6, "outpatient"),
            ("claim_auto_debit_yes", 135.9, 330.6, "yes"),
        ]
        for key, x, y, val in hyundai_chk:
            out[key] = {
                "placements": [
                    {
                        "page": 0,
                        "x": x,
                        "y": y,
                        "width": CHK_SIZE,
                        "height": CHK_SIZE,
                        "fontSize": 10,
                        "align": "center",
                        "checkedValue": val,
                        "checkboxStyle": "check",
                    }
                ]
            }

        accident_cell = next((c for c in cells if 98 <= c.x0 <= 105 and abs(c.top - 392) < 5), None)
        if accident_cell:
            yb = pdf_y_bottom(ph, accident_cell.bottom)
            out["claim_accident_datetime"] = {
                "placements": [
                    {**cell_text_placement(ph, Cell(98, 138, accident_cell.top, accident_cell.bottom)), "datePart": "year", "align": "center"},
                    {**cell_text_placement(ph, Cell(160, 200, accident_cell.top, accident_cell.bottom)), "datePart": "month", "align": "center"},
                    {**cell_text_placement(ph, Cell(212, 252, accident_cell.top, accident_cell.bottom)), "datePart": "day", "align": "center"},
                    {**cell_text_placement(ph, Cell(270, 290, accident_cell.top, accident_cell.bottom)), "datePart": "hour", "align": "center"},
                    {**cell_text_placement(ph, Cell(290, 320, accident_cell.top, accident_cell.bottom)), "datePart": "minute", "align": "center"},
                ],
                "textOutput": {
                    "mode": "segments",
                    "valueKind": "datetime",
                    "segments": [{"datePart": "year"}, {"datePart": "month"}, {"datePart": "day"}, {"datePart": "hour"}, {"datePart": "minute"}],
                },
            }

        desc_cell = next((c for c in cells if c.x0 < 120 and abs(c.top - 370) < 8), None)
        if desc_cell:
            put_text("claim_description", desc_cell)
        hosp_cell = next((c for c in cells if 250 <= c.x0 < 350 and abs(c.top - 370) < 8), None)
        if hosp_cell:
            put_text("claim_hospital_name", hosp_cell)
        bank_cell = next((c for c in cells if 126 <= c.x0 <= 132 and abs(c.top - 635.9) < 4), None) or next(
            (c for c in cells if 126 <= c.x0 <= 132 and abs(c.top - 330) < 8), None
        )
        if bank_cell:
            put_text("payment_bank_name", bank_cell)
            holder = pick_cell_by_x_band(row_cells(cells, {"top": bank_cell.top + 1}), 220, 360)
            put_text("payment_account_holder", holder)
            acct_cell = pick_cell_by_x_band(row_cells(cells, {"top": bank_cell.top + 1}), 400, 560)
            if acct_cell:
                first = acct_cell.x0 + 6
                step = max(14, (acct_cell.width() - 12) / 13)
                plist = []
                for i in range(13):
                    plist.append(
                        {
                            "page": 0,
                            "x": round(first + step * i, 2),
                            "y": pdf_y_bottom(ph, acct_cell.bottom - 6),
                            "width": 14,
                            "height": 16,
                            "fontSize": FONT,
                            "align": "center",
                            "positionAnchor": "center",
                            "charIndex": i,
                        }
                    )
                out["payment_account_number"] = build_digit_field(plist, 13)

        sig_cell = next((c for c in cells if c.x0 > 400 and c.top > 630), None)
        if sig_cell:
            out["signature_insured"] = {
                "placements": [
                    {
                        "page": 0,
                        "x": sig_cell.x0 + 2,
                        "y": pdf_y_bottom(ph, sig_cell.bottom),
                        "width": 90,
                        "height": 28,
                        "fontSize": None,
                        "align": "left",
                    }
                ]
            }

    return out


def meritz_row_value_box(page, words, row_label: str, value_index: int = 0) -> dict | None:
    """메리츠: 라벨 단어 오른쪽 빈 영역 (lines 없음 — 단어 행 + 고정 폭)."""
    ph = float(page.height)
    labels = [w for w in words if row_label in w["text"]]
    if not labels:
        return None
    lw = labels[0]
    row_words = [w for w in words if abs(w["top"] - lw["top"]) < 8]
    row_words.sort(key=lambda w: w["x0"])
    # 값은 라벨 블록 직후 x 구간
    x_start = lw["x1"] + 6
    for w in row_words:
        if w["x0"] > lw["x1"] + 4 and w["text"] not in ("▶", "◀", "-", "번호", "성명"):
            x_start = max(x_start, w["x1"] + 4)
    if row_label == "증권번호":
        x_start = 120
        width = 200
    elif row_label in ("작성자", "작성일자"):
        x_start = lw["x1"] + 8
        width = 140
    elif "성명" in row_label or row_label == "성명":
        x_start = max(120, x_start)
        width = 140
    elif row_label in ("금융", "금융기관"):
        x_start = 180
        width = 160
    else:
        width = 160
    width = min(width, max(80, 575 - x_start))
    top = lw["top"] - 2
    bottom = lw["bottom"] + 8
    return cell_text_placement(ph, Cell(x_start, x_start + width, top, bottom))


def meritz_claim_coords() -> dict[str, Any]:
    path = SPLIT / "meritz_claim_form_p1.pdf"
    out: dict[str, Any] = {}
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        ph = float(page.height)
        words = page.extract_words()

        for key, label in [
            ("contractor_name", "계약자"),
            ("insured_name", "피보험자"),
            ("claim_policy_number", "증권번호"),
        ]:
            pl = meritz_row_value_box(page, words, label)
            if pl:
                out[key] = {"placements": [pl]}

        # 주민번호 칸 — 13개 작은 사각형 클러스터 (두 행)
        for row_top, field_key in [(99, "contractor_ssn"), (126, "insured_ssn")]:
            rects = digit_rects_in_band(page, row_top - 3, row_top + 25)
            if len(rects) >= 6:
                first_x = rects[0]["x"]
                last_x = rects[-1]["x"]
                step = (last_x - first_x) / 12 if last_x > first_x else 15
                y = rects[0]["y"]
                plist = []
                for i in range(13):
                    extra = 8 if i > 5 else 0
                    plist.append(
                        {
                            "page": 0,
                            "x": round(first_x + step * i + extra, 2),
                            "y": y,
                            "width": 14,
                            "height": 16,
                            "fontSize": FONT,
                            "align": "center",
                            "positionAnchor": "center",
                            "charIndex": i,
                        }
                    )
                out[field_key] = build_digit_field(plist, 13)

        phone_pl = meritz_row_value_box(page, words, "연락처")
        if phone_pl:
            base = phone_pl
            out["claim_notify_phone"] = {
                "placements": [
                    {**base, "x": 180, "width": 45, "sliceStart": 0, "sliceEnd": 3, "align": "center"},
                    {**base, "x": 235, "width": 50, "sliceStart": 3, "sliceEnd": 7, "align": "center"},
                    {**base, "x": 295, "width": 55, "sliceStart": 7, "sliceEnd": 11, "align": "center"},
                ],
                "textOutput": {
                    "mode": "segments",
                    "valueKind": "digits_only",
                    "segments": [{"sliceStart": 0, "sliceEnd": 3}, {"sliceStart": 3, "sliceEnd": 7}, {"sliceStart": 7, "sliceEnd": 11}],
                },
            }

        # 체크박스 — □ 없음: 작은 사각 + 텍스트 왼쪽 근사
        for key, pat, val, x_approx, y_pdf in [
            ("claim_type_disease", "질병", "disease", 98, 470),
            ("claim_type_injury", "상해", "injury", 234, 470),
            ("claim_medical_aid_yes", "수급", "yes", 200, 676),
            ("claim_medical_aid_no", "아님", "no", 280, 676),
            ("claim_accident_inpatient", "입원", "inpatient", 380, 420),
            ("claim_accident_outpatient", "통원", "outpatient", 450, 420),
            ("claim_notify_channel_email", "E-mail", "email", 120, 600),
            ("claim_notify_channel_fax", "FAX", "fax", 200, 600),
            ("claim_notify_channel_phone", "유선", "phone", 280, 600),
        ]:
            out[key] = {
                "placements": [
                    {
                        "page": 0,
                        "x": x_approx,
                        "y": y_pdf,
                        "width": CHK_SIZE,
                        "height": CHK_SIZE,
                        "fontSize": 10,
                        "align": "center",
                        "checkedValue": val,
                        "checkboxStyle": "check",
                    }
                ]
            }

        bank_pl = meritz_row_value_box(page, words, "금융기관") or meritz_row_value_box(page, words, "금융")
        if bank_pl:
            out["payment_bank_name"] = {"placements": [bank_pl]}
        holder_pl = meritz_row_value_box(page, words, "예금주")
        if holder_pl:
            out["payment_account_holder"] = {"placements": [holder_pl]}
        acct_pl = digit_rects_in_band(page, 250, 290)
        if len(acct_pl) < 14:
            first_x, y = 280, 220
            step = 15.2
            acct_pl = [
                {
                    "page": 0,
                    "x": round(first_x + step * i, 2),
                    "y": y,
                    "width": 14,
                    "height": 16,
                    "fontSize": FONT,
                    "align": "center",
                    "positionAnchor": "center",
                }
                for i in range(14)
            ]
        out["payment_account_number"] = build_digit_field(acct_pl, 14)

        written_pl = meritz_row_value_box(page, words, "작성일자")
        if written_pl:
            out["claim_written_date"] = {"placements": [written_pl]}
        applicant_pl = meritz_row_value_box(page, words, "작성자")
        if applicant_pl:
            out["claim_applicant_name"] = {"placements": [applicant_pl]}
        out["signature_insured"] = {
            "placements": [
                {"page": 0, "x": 400, "y": 120, "width": 90, "height": 32, "fontSize": None, "align": "left"}
            ]
        }
        out["signature_guardian"] = {
            "placements": [
                {"page": 0, "x": 400, "y": 95, "width": 90, "height": 32, "fontSize": None, "align": "left"}
            ]
        }

    return out


def consent_page_coords(pdf_path: Path, page_count: int, company: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    with pdfplumber.open(pdf_path) as pdf:
        for pi in range(min(page_count, len(pdf.pages))):
            page = pdf.pages[pi]
            ph = float(page.height)
            words = page.extract_words()
            agree_rows: list[tuple[dict, dict]] = []
            seen_y: set[float] = set()
            for w in words:
                if w["text"] not in ("동의함", "동의하지"):
                    continue
                yk = round(w["top"], 1)
                if yk in seen_y and w["text"] == "동의하지":
                    continue
                rects = [
                    r
                    for r in page.rects or []
                    if abs(r["top"] - w["top"]) < 8 and 4 <= r["width"] <= 20 and r["x0"] < w["x0"]
                ]
                if not rects:
                    continue
                r = max(rects, key=lambda x: x["x0"])
                box = {
                    "x": round(r["x0"], 2),
                    "y": pdf_y_bottom(ph, r["bottom"]),
                    "width": CHK_SIZE,
                    "height": CHK_SIZE,
                }
                row_words = [x for x in words if abs(x["top"] - w["top"]) < 6]
                dis = next((x for x in row_words if x["text"] == "동의하지"), None)
                ag = next((x for x in row_words if x["text"] == "동의함"), None)
                if w["text"] == "동의함" and ag and dis:
                    seen_y.add(yk)
                    disagree_rects = [
                        r2
                        for r2 in page.rects or []
                        if abs(r2["top"] - dis["top"]) < 8 and 4 <= r2["width"] <= 20 and r2["x0"] < dis["x0"]
                    ]
                    disagree_box = box
                    if disagree_rects:
                        dr = max(disagree_rects, key=lambda x: x["x0"])
                        disagree_box = {
                            "x": round(dr["x0"], 2),
                            "y": pdf_y_bottom(ph, dr["bottom"]),
                            "width": CHK_SIZE,
                            "height": CHK_SIZE,
                        }
                    agree_rects = [
                        r2
                        for r2 in page.rects or []
                        if abs(r2["top"] - ag["top"]) < 8 and 4 <= r2["width"] <= 20 and r2["x0"] < ag["x0"]
                    ]
                    agree_box = disagree_box
                    if agree_rects:
                        ar = max(agree_rects, key=lambda x: x["x0"])
                        agree_box = {
                            "x": round(ar["x0"], 2),
                            "y": pdf_y_bottom(ph, ar["bottom"]),
                            "width": CHK_SIZE,
                            "height": CHK_SIZE,
                        }
                    agree_rows.append((disagree_box, agree_box))
            agree_rows.sort(key=lambda pair: (-pair[0]["y"], pair[0]["x"]))
            for idx, (dis_box, ag_box) in enumerate(agree_rows):
                fk = f"consent_p{pi + 1}_agree_{idx + 1}"
                out[fk] = {
                    "placements": [
                        {**chk_placement(pi, dis_box, "disagree"), "checkedValue": "disagree"},
                        {**chk_placement(pi, ag_box, "agree"), "checkedValue": "agree"},
                    ],
                    "dataMappingExtra": {"consentChoice": True},
                }

            name_w = [
                w
                for w in words
                if "성명" in w["text"] and ("피보험" in " ".join(x["text"] for x in words if abs(x["top"] - w["top"]) < 8) or w["top"] > ph * 0.55)
            ]
            if name_w:
                w = name_w[-1]
                out[f"consent_p{pi + 1}_insured_name"] = {
                    "placements": [
                        cell_text_placement(ph, Cell(w["x1"] + 8, w["x1"] + 140, w["top"] - 2, w["bottom"] + 10), pi)
                    ]
                }
            sig_w = [w for w in words if "서명" in w["text"]]
            if sig_w:
                w = sig_w[0]
                out[f"consent_p{pi + 1}_signature_insured"] = {
                    "placements": [
                        {
                            "page": pi,
                            "x": round(w["x1"] + 4, 2),
                            "y": pdf_y_bottom(ph, w["bottom"]) - 4,
                            "width": 90,
                            "height": 28,
                            "fontSize": None,
                            "align": "left",
                        }
                    ]
                }
    return out


def p6_offset_report() -> list[dict]:
    """현대 p6 예시 vs p1 셀 기준 (검증용)."""
    orig_p = ORIG / "hyundai_claim.pdf"
    if not orig_p.is_file():
        return []
    report = []
    with pdfplumber.open(orig_p) as pdf:
        if len(pdf.pages) < 6:
            return []
        p1 = pdf.pages[0]
        p6 = pdf.pages[5]
        for label in ["직장", "피보험자"]:
            w1 = [w for w in p1.extract_words() if label in w["text"]]
            w6 = [w for w in p6.extract_words() if label in w["text"]]
            if w1 and w6:
                report.append(
                    {
                        "label": label,
                        "p1_top": round(w1[0]["top"], 2),
                        "p6_top": round(w6[0]["top"], 2),
                        "delta_top_pt": round(w6[0]["top"] - w1[0]["top"], 2),
                    }
                )
    return report


def main():
    result = {
        "hyundai-marine.claim_form": hyundai_claim_coords(),
        "meritz-fire.claim_form": meritz_claim_coords(),
        "hyundai-marine.consent_form": consent_page_coords(SPLIT / "hyundai_consent_p2-5.pdf", 4, "hyundai"),
        "meritz-fire.consent_form": consent_page_coords(SPLIT / "meritz_consent_p2-4.pdf", 3, "meritz"),
        "p6OffsetReport": p6_offset_report(),
    }
    json.dump(result, sys.stdout, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()