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

_SCRIPT_DIR = __file__.rsplit("/", 1)[0] if "/" in __file__ else "."
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)
from pathlib import Path
from typing import Any

import pdfplumber

from manual_claim_coords_363 import (
    hyundai_claim_coords_manual,
    hyundai_consent_header_manual,
    merge_manual_coords,
    meritz_claim_coords_manual,
)
from raster_pdf_cells_363 import (
    GrayPage,
    HYUNDAI_PHONE_BOXES,
    HYUNDAI_SSN_LEFTS,
    HYUNDAI_SSN_RIGHTS,
    box_centers_to_placements,
    digit_boxes_from_band,
    search_best_digit_band,
    validated_boxes_from_reference,
)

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


def words_on_row(words: list[dict], top: float, tol: float = 6.0) -> list[dict]:
    return sorted([w for w in words if abs(w["top"] - top) < tol], key=lambda w: w["x0"])


def word_by_text(words: list[dict], text: str, *, after_top: float | None = None) -> dict | None:
    hits = [w for w in words if text in w["text"]]
    if after_top is not None:
        hits = [w for w in hits if w["top"] >= after_top - 1]
    if not hits:
        return None
    return hits[0]


def value_box_right_of(words: list[dict], ph: float, label: str, *, width: float = 140, after_top: float | None = None) -> dict | None:
    lw = word_by_text(words, label, after_top=after_top)
    if not lw:
        return None
    row = words_on_row(words, lw["top"])
    x_start = lw["x1"] + 8
    for w in row:
        if w["x0"] <= lw["x1"] + 2:
            continue
        if w["text"] in ("▶", ":", "①", "②", "③", "④", "⑤", "성명", "주민번호", "-"):
            continue
        if abs(w["top"] - lw["top"]) > 4 and w["text"] not in ("성명",):
            break
        x_start = max(x_start, w["x1"] + 4)
    if label == "증권번호":
        x_start = max(120, x_start)
    top = lw["top"] - 3
    bottom = lw["bottom"] + 10
    x_end = min(x_start + width, 575)
    return cell_text_placement(ph, Cell(x_start, x_end, top, bottom))


def date_segments_before_units(
    ph: float,
    words: list[dict],
    row_top: float,
    unit_parts: list[tuple[str, str]],
    page: int = 0,
) -> dict | None:
    """unit_parts: [(datePart, unit_label)] e.g. ('year','년')."""
    row = words_on_row(words, row_top, 8)
    placements = []
    for part, label in unit_parts:
        unit_w = next((w for w in row if label in w["text"]), None)
        if not unit_w:
            return None
        gap_left = unit_w["x0"] - 4
        x0 = max(12.0, gap_left - 42)
        cell = Cell(x0, max(gap_left, x0 + 18), unit_w["top"] - 2, unit_w["bottom"] + 8)
        placements.append({**cell_text_placement(ph, cell, page), "datePart": part, "align": "center"})
    return {
        "placements": placements,
        "textOutput": {
            "mode": "segments",
            "valueKind": "datetime" if any(p[0] in ("hour", "minute") for p in unit_parts) else "date",
            "segments": [{"datePart": p[0]} for p in unit_parts],
        },
    }


def hyundai_digit_row(
    gp: GrayPage,
    band_top: float,
    band_bottom: float,
    *,
    reference_lefts: list[float] | None,
    digit_count: int,
) -> list[tuple[float, float]]:
    detected = digit_boxes_from_band(gp, band_top, band_bottom, digit_count=digit_count, hyphen_near_x=395.0)
    if reference_lefts and len(detected) == digit_count:
        ok = sum(1 for (bx0, _), ref in zip(detected, reference_lefts) if abs(bx0 - ref) <= 2.0)
        if ok >= digit_count - 2:
            return detected
    if reference_lefts and len(reference_lefts) == digit_count:
        if digit_count == 11:
            return list(HYUNDAI_PHONE_BOXES)
        return validated_boxes_from_reference(reference_lefts, HYUNDAI_SSN_RIGHTS)
    return detected


def hyundai_claim_coords() -> dict[str, Any]:
    path = SPLIT / "hyundai_claim_form_p1.pdf"
    out: dict[str, Any] = {}
    gp = GrayPage.from_pdf(path, 0)
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        ph = float(page.height)
        words = page.extract_words()

        def put_text(key: str, pl: dict | None):
            if pl:
                out[key] = {"placements": [pl]}

        insured_hdr = next((w for w in words if w["text"] == "피보험자" and w["top"] < 250), None)
        if insured_hdr:
            row = words_on_row(words, insured_hdr["top"])
            name_mark = next((w for w in row if w["text"] == "성명"), insured_hdr)
            put_text(
                "insured_name",
                cell_text_placement(ph, Cell(126, 190, insured_hdr["top"] - 2, insured_hdr["bottom"] + 10)),
            )
            ssn_top, ssn_bottom, _ = search_best_digit_band(gp, 225.6, HYUNDAI_SSN_LEFTS, search=20, band_h=18)
            ssn_boxes = hyundai_digit_row(gp, ssn_top, ssn_bottom, reference_lefts=HYUNDAI_SSN_LEFTS, digit_count=13)
            out["insured_ssn"] = build_digit_field(
                box_centers_to_placements(ssn_boxes, 0, gp, ssn_top, ssn_bottom),
                13,
            )

        job_row = next((w for w in words if "직장" in w["text"] and w["top"] < 260), None)
        if job_row:
            put_text(
                "insured_job",
                cell_text_placement(ph, Cell(126, 200, job_row["top"] - 2, job_row["bottom"] + 10)),
            )

        contractor_hdr = [w for w in words if w["text"] == "계약자" and w["top"] < 300]
        if contractor_hdr:
            cw = contractor_hdr[0]
            row_words = words_on_row(words, cw["top"])
            name_anchor = next((w for w in row_words if w["text"] == "성명"), cw)
            put_text(
                "contractor_name",
                cell_text_placement(ph, Cell(126, 190, cw["top"] - 2, cw["bottom"] + 10)),
            )
            ctr_top, ctr_bottom, _ = search_best_digit_band(gp, 270.8, HYUNDAI_SSN_LEFTS, search=20, band_h=18)
            ctr_boxes = hyundai_digit_row(gp, ctr_top, ctr_bottom, reference_lefts=HYUNDAI_SSN_LEFTS, digit_count=13)
            out["contractor_ssn"] = build_digit_field(
                box_centers_to_placements(ctr_boxes, 0, gp, ctr_top, ctr_bottom),
                13,
            )

        notify_row = next((w for w in words if w["text"] == "연락처" and 280 < w["top"] < 310), None)
        if notify_row:
            row_words = words_on_row(words, notify_row["top"])
            name_w = next((w for w in row_words if "성명" in w["text"] or w["text"] == "성명"), None)
            if name_w:
                put_text(
                    "claim_notify_name",
                    cell_text_placement(ph, Cell(126, 205, notify_row["top"] - 2, notify_row["bottom"] + 10)),
                )
            phone_top, phone_bottom = 290.0, 308.0
            phone_boxes = list(HYUNDAI_PHONE_BOXES)
            phone_pls = box_centers_to_placements(phone_boxes, 0, gp, phone_top, phone_bottom)
            for i, pl in enumerate(phone_pls):
                if i < 3:
                    pl["sliceStart"], pl["sliceEnd"] = 0, 3
                elif i < 7:
                    pl["sliceStart"], pl["sliceEnd"] = 3, 7
                else:
                    pl["sliceStart"], pl["sliceEnd"] = 7, 11
            out["claim_notify_phone"] = {
                "placements": phone_pls,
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

        y_row = 398.5
        out["claim_accident_datetime"] = {
            "placements": [
                {**cell_text_placement(ph, Cell(91, 138, y_row - 2, y_row + 16), 0), "datePart": "year", "align": "center"},
                {**cell_text_placement(ph, Cell(160, 190, y_row - 2, y_row + 16), 0), "datePart": "month", "align": "center"},
                {**cell_text_placement(ph, Cell(212, 244, y_row - 2, y_row + 16), 0), "datePart": "day", "align": "center"},
                {**cell_text_placement(ph, Cell(268, 288, y_row - 2, y_row + 16), 0), "datePart": "hour", "align": "center"},
                {**cell_text_placement(ph, Cell(290, 312, y_row - 2, y_row + 16), 0), "datePart": "minute", "align": "center"},
            ],
            "textOutput": {
                "mode": "segments",
                "valueKind": "datetime",
                "segments": [
                    {"datePart": "year"},
                    {"datePart": "month"},
                    {"datePart": "day"},
                    {"datePart": "hour"},
                    {"datePart": "minute"},
                ],
            },
        }

        desc_w = word_by_text(words, "치료경위")
        if desc_w:
            put_text(
                "claim_description",
                cell_text_placement(ph, Cell(126, 330, desc_w["top"] - 2, desc_w["bottom"] + 40)),
            )
        hosp_w = word_by_text(words, "병원명", after_top=400)
        if hosp_w:
            put_text(
                "claim_hospital_name",
                cell_text_placement(ph, Cell(hosp_w["x1"] + 8, hosp_w["x1"] + 120, hosp_w["top"] - 2, hosp_w["bottom"] + 10)),
            )
        dept_w = next((w for w in words if w["text"] == "진료과" and w["top"] > 400), None)
        if dept_w:
            put_text(
                "claim_hospital_department",
                cell_text_placement(ph, Cell(dept_w["x1"] + 8, dept_w["x1"] + 90, dept_w["top"] - 2, dept_w["bottom"] + 10)),
            )

        veh_w = word_by_text(words, "차량번호", after_top=400)
        if veh_w:
            put_text(
                "claim_vehicle_number",
                cell_text_placement(ph, Cell(126, 210, veh_w["top"] - 2, veh_w["bottom"] + 12)),
            )
        seat_w = word_by_text(words, "탑승위치", after_top=400)
        if seat_w:
            put_text(
                "claim_vehicle_seat",
                cell_text_placement(ph, Cell(270, 400, seat_w["top"] - 2, seat_w["bottom"] + 12)),
            )
        insurer_w = next((w for w in words if w["text"] == "보험사" and w["top"] > 480), None)
        if insurer_w:
            put_text(
                "claim_auto_insurer",
                cell_text_placement(ph, Cell(insurer_w["x1"] + 4, insurer_w["x1"] + 120, insurer_w["top"] - 2, insurer_w["bottom"] + 10)),
            )
        auto_mgr = next((w for w in words if w["text"] == "담당자명" and w["top"] > 480), None)
        if auto_mgr:
            put_text(
                "claim_auto_manager",
                cell_text_placement(ph, Cell(auto_mgr["x1"] + 4, auto_mgr["x1"] + 100, auto_mgr["top"] - 2, auto_mgr["bottom"] + 10)),
            )
        auto_phone = next((w for w in words if w["text"] == "연락처" and w["top"] > 490), None)
        if auto_phone:
            put_text(
                "claim_auto_phone",
                cell_text_placement(ph, Cell(auto_phone["x1"] + 4, auto_phone["x1"] + 110, auto_phone["top"] - 2, auto_phone["bottom"] + 10)),
            )

        cov_chk = [
            ("claim_coverage_actual_medical", 94.0, 522.3, "actual_medical"),
            ("claim_coverage_hospital_daily", 146.8, 522.3, "hospital_daily"),
            ("claim_coverage_diagnosis", 191.6, 522.3, "diagnosis"),
            ("claim_coverage_surgery", 230.0, 522.3, "surgery"),
            ("claim_coverage_disability", 268.3, 522.3, "disability"),
            ("claim_coverage_death", 314.8, 522.3, "death"),
            ("claim_coverage_other", 343.4, 522.3, "other"),
            ("claim_other_insurance_samsung_fire", 94.0, 545.3, "samsung_fire"),
            ("claim_other_insurance_other", 375.0, 545.3, "other"),
            ("claim_motorcycle_yes", 494.8, 477.5, "yes"),
            ("claim_auto_insurance_yes", 192.2, 501.2, "yes"),
        ]
        for key, x, y, val in cov_chk:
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

        bank_w = word_by_text(words, "금융기관명", after_top=600)
        if bank_w:
            pay_top = bank_w["top"] - 3
            pay_bottom = bank_w["top"] + 16
            put_text(
                "payment_bank_name",
                cell_text_placement(ph, Cell(126, 186, pay_top, pay_bottom)),
            )
            acct_boxes = digit_boxes_from_band(gp, pay_top, pay_bottom, x0=198, x1=408, digit_count=14)
            out["payment_account_number"] = build_digit_field(
                box_centers_to_placements(acct_boxes, 0, gp, pay_top, pay_bottom),
                14,
            )
            hold_w = next((w for w in words if w["text"] == "예금주" and w["top"] > 610), None)
            if hold_w:
                put_text(
                    "payment_account_holder",
                    cell_text_placement(ph, Cell(480, 558, hold_w["top"] - 2, hold_w["top"] + 16)),
                )

        wy = 705.3
        out["claim_written_date"] = {
            "placements": [
                {**cell_text_placement(ph, Cell(95, 138, wy - 2, wy + 16), 0), "datePart": "year", "align": "center"},
                {**cell_text_placement(ph, Cell(160, 182, wy - 2, wy + 16), 0), "datePart": "month", "align": "center"},
                {**cell_text_placement(ph, Cell(210, 228, wy - 2, wy + 16), 0), "datePart": "day", "align": "center"},
            ],
            "textOutput": {
                "mode": "segments",
                "valueKind": "date",
                "segments": [{"datePart": "year"}, {"datePart": "month"}, {"datePart": "day"}],
            },
        }
        applicant = next((w for w in words if w["text"] == "성" and w["top"] > 700), None)
        if applicant:
            put_text(
                "claim_applicant_name",
                cell_text_placement(ph, Cell(420, 500, applicant["top"] - 2, applicant["bottom"] + 12)),
            )
        sig_w = next((w for w in words if w["text"] == "명" and w["top"] > 700), None)
        if sig_w:
            out["signature_insured"] = {
                "placements": [
                    {
                        "page": 0,
                        "x": round(sig_w["x1"] + 6, 2),
                        "y": pdf_y_bottom(ph, sig_w["bottom"]) - 4,
                        "width": 90,
                        "height": 28,
                        "fontSize": None,
                        "align": "left",
                    }
                ]
            }

    return merge_manual_coords(out, hyundai_claim_coords_manual())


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
    gp = GrayPage.from_pdf(path, 0)
    with pdfplumber.open(path) as pdf:
        page = pdf.pages[0]
        ph = float(page.height)
        words = page.extract_words()

        def put_text(key: str, pl: dict | None):
            if pl:
                out[key] = {"placements": [pl]}

        contractor = word_by_text(words, "계약자")
        if contractor:
            row = words_on_row(words, contractor["top"])
            nm = next((w for w in row if w["text"] == "성명"), contractor)
            put_text(
                "contractor_name",
                cell_text_placement(ph, Cell(nm["x1"] + 10, nm["x1"] + 120, contractor["top"] - 2, contractor["bottom"] + 12)),
            )
            c_top, c_bottom, _ = search_best_digit_band(gp, 101.0, HYUNDAI_SSN_LEFTS, search=24, band_h=22, x0=218, x1=555)
            c_boxes = hyundai_digit_row(gp, c_top, c_bottom, reference_lefts=HYUNDAI_SSN_LEFTS, digit_count=13)
            out["contractor_ssn"] = build_digit_field(
                box_centers_to_placements(c_boxes, 0, gp, c_top, c_bottom),
                13,
            )

        insured = word_by_text(words, "피보험자")
        if insured:
            row = words_on_row(words, insured["top"])
            nm = next((w for w in row if w["text"] == "성명"), None)
            if nm:
                put_text(
                    "insured_name",
                    cell_text_placement(ph, Cell(nm["x1"] + 10, nm["x1"] + 120, insured["top"] - 2, insured["bottom"] + 12)),
                )
            i_top, i_bottom, _ = search_best_digit_band(gp, 137.0, HYUNDAI_SSN_LEFTS, search=24, band_h=22, x0=218, x1=555)
            i_boxes = hyundai_digit_row(gp, i_top, i_bottom, reference_lefts=HYUNDAI_SSN_LEFTS, digit_count=13)
            out["insured_ssn"] = build_digit_field(
                box_centers_to_placements(i_boxes, 0, gp, i_top, i_bottom),
                13,
            )

        pol = word_by_text(words, "증권번호")
        if pol:
            put_text(
                "claim_policy_number",
                cell_text_placement(ph, Cell(pol["x1"] + 12, 340, pol["top"] - 2, pol["bottom"] + 12)),
            )

        workplace = word_by_text(words, "직장명")
        if workplace:
            put_text(
                "claim_workplace_name",
                cell_text_placement(ph, Cell(workplace["x1"] + 10, 530, workplace["top"] - 2, workplace["bottom"] + 12)),
            )

        notify = next((w for w in words if w["text"] == "성명" and w["top"] > 160 and w["top"] < 200), None)
        if notify:
            put_text(
                "claim_notify_name",
                cell_text_placement(ph, Cell(notify["x1"] + 10, notify["x1"] + 120, notify["top"] - 2, notify["bottom"] + 12)),
            )

        phone_row = next((w for w in words if "연" in w["text"] and "락" in w["text"] and w["top"] > 170), None)
        if phone_row:
            p_top, p_bottom, _ = search_best_digit_band(gp, phone_row["top"], HYUNDAI_SSN_LEFTS[:11], search=18, band_h=20, x0=218, x1=530)
            phone_boxes = digit_boxes_from_band(gp, p_top, p_bottom, x0=218, x1=530, digit_count=11)
            if len(phone_boxes) < 11:
                phone_boxes = list(HYUNDAI_PHONE_BOXES)
            phone_pls = box_centers_to_placements(phone_boxes, 0, gp, p_top, p_bottom)
            for i, pl in enumerate(phone_pls):
                if i < 3:
                    pl["sliceStart"], pl["sliceEnd"] = 0, 3
                elif i < 7:
                    pl["sliceStart"], pl["sliceEnd"] = 3, 7
                else:
                    pl["sliceStart"], pl["sliceEnd"] = 7, 11
            out["claim_notify_phone"] = {
                "placements": phone_pls,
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

        for key, x, y, val in [
            ("claim_type_disease", 218.0, 470.0, "disease"),
            ("claim_type_injury", 290.0, 470.0, "injury"),
            ("claim_medical_aid_yes", 218.0, 676.0, "yes"),
            ("claim_medical_aid_no", 290.0, 676.0, "no"),
            ("claim_accident_inpatient", 380.0, 420.0, "inpatient"),
            ("claim_accident_outpatient", 450.0, 420.0, "outpatient"),
            ("claim_notify_channel_email", 120.0, 600.0, "email"),
            ("claim_notify_channel_fax", 200.0, 600.0, "fax"),
            ("claim_notify_channel_phone", 280.0, 600.0, "phone"),
        ]:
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

        bank = word_by_text(words, "금융기관명") or word_by_text(words, "금융기관")
        if bank:
            put_text(
                "payment_bank_name",
                cell_text_placement(ph, Cell(bank["x1"] + 14, bank["x1"] + 130, bank["top"] - 2, bank["bottom"] + 12)),
            )
        holder = word_by_text(words, "예금주")
        if holder and holder["top"] > 200:
            put_text(
                "payment_account_holder",
                cell_text_placement(ph, Cell(holder["x1"] + 14, holder["x1"] + 110, holder["top"] - 2, holder["bottom"] + 12)),
            )
        holder_ssn = word_by_text(words, "예금주")  # same row often has 주민번호
        ssn_label = next((w for w in words if "주민" in w["text"] and holder and abs(w["top"] - holder["top"]) < 8), None)
        if ssn_label and holder:
            hs_top, hs_bottom, _ = search_best_digit_band(gp, holder["top"], HYUNDAI_SSN_LEFTS, search=20, band_h=20, x0=280, x1=555)
            hs_boxes = hyundai_digit_row(gp, hs_top, hs_bottom, reference_lefts=HYUNDAI_SSN_LEFTS, digit_count=13)
            out["payment_account_holder_ssn"] = build_digit_field(
                box_centers_to_placements(hs_boxes, 0, gp, hs_top, hs_bottom),
                13,
            )

        acct_label = next((w for w in words if "계좌번호" in w["text"] or w["text"] == "계좌"), None)
        if acct_label:
            a_top, a_bottom, _ = search_best_digit_band(gp, acct_label["top"], HYUNDAI_SSN_LEFTS[:14], search=22, band_h=20, x0=280, x1=555)
            acct_boxes = digit_boxes_from_band(gp, a_top, a_bottom, x0=280, x1=555, digit_count=14)
            out["payment_account_number"] = build_digit_field(
                box_centers_to_placements(acct_boxes, 0, gp, a_top, a_bottom),
                14,
            )

        accident = word_by_text(words, "사고일시") or word_by_text(words, "사고발생")
        if accident:
            ay = accident["top"]
            parts = [
                w for w in words_on_row(words, ay, 8) if w["text"] in ("년", "월", "일", "시", "분", "시경")
            ]
            if len(parts) >= 3:
                segs = []
                unit_map = [("year", "년"), ("month", "월"), ("day", "일")]
                if any(w["text"] in ("시", "시경") for w in parts):
                    unit_map.append(("hour", "시" if any(w["text"] == "시" for w in parts) else "시경"))
                for part, label in unit_map:
                    unit_w = next((w for w in parts if label in w["text"]), None)
                    if unit_w:
                        gap_left = unit_w["x0"] - 4
                        x0 = max(12.0, gap_left - 42)
                        segs.append(
                            {
                                **cell_text_placement(ph, Cell(x0, max(gap_left, x0 + 18), unit_w["top"] - 2, unit_w["bottom"] + 8)),
                                "datePart": part,
                                "align": "center",
                            }
                        )
                if segs:
                    out["claim_accident_datetime"] = {
                        "placements": segs,
                        "textOutput": {
                            "mode": "segments",
                            "valueKind": "datetime",
                            "segments": [{"datePart": s["datePart"]} for s in segs],
                        },
                    }

        written = word_by_text(words, "작성일자")
        if written:
            wdate = date_segments_before_units(
                ph, words, written["top"], [("year", "년"), ("month", "월"), ("day", "일")]
            )
            if wdate:
                out["claim_written_date"] = wdate

        writer = word_by_text(words, "작성자")
        if writer:
            put_text(
                "claim_applicant_name",
                cell_text_placement(ph, Cell(writer["x1"] + 10, writer["x1"] + 110, writer["top"] - 2, writer["bottom"] + 12)),
            )
        guardian = word_by_text(words, "법정대리인")
        if guardian:
            put_text(
                "claim_guardian_name",
                cell_text_placement(ph, Cell(guardian["x1"] + 10, guardian["x1"] + 110, guardian["top"] - 2, guardian["bottom"] + 12)),
            )

        sig = word_by_text(words, "서명") or word_by_text(words, "(서")
        if sig:
            out["signature_insured"] = {
                "placements": [
                    {
                        "page": 0,
                        "x": round(sig["x1"] + 6, 2),
                        "y": pdf_y_bottom(ph, sig["bottom"]) - 4,
                        "width": 90,
                        "height": 32,
                        "fontSize": None,
                        "align": "left",
                    }
                ]
            }
        out["signature_guardian"] = {
            "placements": [
                {"page": 0, "x": 400, "y": 95, "width": 90, "height": 32, "fontSize": None, "align": "left"}
            ]
        }

    return merge_manual_coords(out, meritz_claim_coords_manual())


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

            if company == "hyundai":
                out.update(hyundai_consent_header_manual(pi, ph))
            else:
                insured_top = next((w for w in words if w["text"] == "피보험자" and w["top"] < ph * 0.25), None)
                if insured_top:
                    row = words_on_row(words, insured_top["top"])
                    name_gap = max(insured_top["x1"] + 10, 120)
                    out[f"consent_p{pi + 1}_insured_name"] = {
                        "placements": [
                            cell_text_placement(
                                ph,
                                Cell(name_gap, name_gap + 160, insured_top["top"] - 2, insured_top["bottom"] + 12),
                                pi,
                            )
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