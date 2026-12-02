"""
Issue #363 4차 — QA 래스터 측정값 SSOT (pdfplumber top → PDF y = H - top/bottom).
"""
from __future__ import annotations

from typing import Any

HYUNDAI_H = 841.68
MERITZ_H = 842.0
FONT = 11
CHK_FONT = 10


def _y_bottom(H: float, bottom_top: float) -> float:
    return round(H - bottom_top, 2)


def _text_row(H: float, top: float, bottom: float, x0: float, x1: float, *, font: float = FONT, page: int = 0):
    return {
        "page": page,
        "x": round(x0 + 3, 2),
        "y": _y_bottom(H, bottom),
        "width": round(x1 - x0 - 6, 2),
        "height": round(bottom - top, 2),
        "fontSize": font,
        "align": "left",
    }


def _center_seg(H: float, top: float, bottom: float, x0: float, x1: float, *, date_part: str | None = None, page: int = 0):
    pl = {
        **_text_row(H, top, bottom, x0, x1, page=page),
        "align": "center",
    }
    if date_part:
        pl["datePart"] = date_part
    return pl


def _digit_centers(H: float, top: float, bottom: float, centers: list[float], *, font: float = FONT, page: int = 0):
    h = bottom - top
    y_center = H - (top + bottom) / 2
    out = []
    for i, cx in enumerate(centers):
        out.append(
            {
                "page": page,
                "x": round(cx, 2),
                "y": round(y_center, 2),
                "width": 22,
                "height": round(h, 2),
                "fontSize": font,
                "align": "center",
                "positionAnchor": "center",
                "charIndex": i,
            }
        )
    return out


def _digit_boxes_lr(H: float, top: float, bottom: float, pairs: list[tuple[float, float]], *, font: float = FONT, page: int = 0):
    centers = [(a + b) / 2 for a, b in pairs]
    widths = [max(10, b - a) for a, b in pairs]
    h = bottom - top
    y_center = H - (top + bottom) / 2
    out = []
    for i, (cx, w) in enumerate(zip(centers, widths)):
        out.append(
            {
                "page": page,
                "x": round(cx, 2),
                "y": round(y_center, 2),
                "width": round(w, 2),
                "height": round(h, 2),
                "fontSize": font,
                "align": "center",
                "positionAnchor": "center",
                "charIndex": i,
            }
        )
    return out


def _textarea_baseline(H: float, top: float, bottom: float, x0: float, x1: float, *, font: float = 11, page: int = 0):
    """stampMultiLine: placement.y 는 첫 줄 baseline."""
    return {
        "page": page,
        "x": round(x0 + 3, 2),
        "y": round(H - top - 10, 2),
        "width": round(x1 - x0 - 6, 2),
        "height": round(bottom - top, 2),
        "fontSize": font,
        "align": "left",
    }


def _chk_box(H: float, x0: float, x1: float, top: float, bottom: float, checked: str, *, page: int = 0):
    w = max(8, min(12, x1 - x0))
    h = max(8, min(10, bottom - top))
    cx = (x0 + x1) / 2
    return _chk(H, cx - w / 2, top, bottom, checked, w=w, h=h, page=page)


def _chk(H: float, x0: float, top: float, bottom: float, checked: str, *, w: float = 9.0, h: float = 10.0, page: int = 0):
    return {
        "page": page,
        "x": round(x0, 2),
        "y": _y_bottom(H, bottom),
        "width": round(w, 2),
        "height": round(h, 2),
        "fontSize": CHK_FONT,
        "align": "center",
        "checkedValue": checked,
        "checkboxStyle": "check",
    }


HYUNDAI_SSN_C = [
    264.15,
    288.15,
    311.85,
    335.6,
    359.6,
    383.4,
    411.15,
    434.85,
    458.85,
    482.6,
    506.4,
    530.3,
    554.15,
]
HYUNDAI_PHONE_C = [264.15, 287.6, 311.4, 341.85, 365.85, 389.6, 413.4, 443.4, 467.4, 491.15, 514.85]


def hyundai_claim_coords_manual() -> dict[str, Any]:
    H = HYUNDAI_H
    o: dict[str, Any] = {}

    o["insured_name"] = {"placements": [_text_row(H, 219.0, 241.8, 125, 205)]}
    o["insured_ssn"] = {
        "placements": _digit_centers(H, 220.8, 241.8, HYUNDAI_SSN_C),
        "textOutput": {"mode": "digits", "digitCount": 13, "valueKind": "digits_only", "digitAlign": "left"},
    }
    o["insured_job"] = {"placements": [_text_row(H, 241.8, 264.2, 125, 205, font=10)]}
    o["contractor_name"] = {"placements": [_text_row(H, 264.2, 287.0, 125, 205)]}
    o["contractor_ssn"] = {
        "placements": _digit_centers(H, 265.8, 287.0, HYUNDAI_SSN_C),
        "textOutput": {"mode": "digits", "digitCount": 13, "valueKind": "digits_only", "digitAlign": "left"},
    }
    o["claim_notify_name"] = {"placements": [_text_row(H, 287.0, 309.5, 125, 205)]}
    phone_pls = _digit_centers(H, 288.5, 309.5, HYUNDAI_PHONE_C)
    for i, pl in enumerate(phone_pls):
        if i < 3:
            pl["sliceStart"], pl["sliceEnd"] = 0, 3
        elif i < 7:
            pl["sliceStart"], pl["sliceEnd"] = 3, 7
        else:
            pl["sliceStart"], pl["sliceEnd"] = 7, 11
    o["claim_notify_phone"] = {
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

    o["claim_notify_target"] = {
        "placements": [
            _chk(H, 131.6, 316.1, 326.0, "insured"),
            _chk(H, 208.1, 316.1, 326.0, "contractor"),
            _chk(H, 274.5, 316.1, 326.0, "other"),
        ]
    }
    o["claim_notify_channel"] = {
        "placements": [
            _chk(H, 130.8, 339.2, 348.1, "sms"),
            _chk(H, 177.6, 339.2, 348.1, "phone"),
            _chk(H, 224.5, 339.2, 348.1, "mail"),
            _chk(H, 271.7, 339.2, 348.1, "email"),
            _chk(H, 333.6, 339.2, 348.1, "fax"),
        ]
    }
    o["claim_planner_sms"] = {
        "placements": [
            _chk(H, 488.8, 358.1, 367.0, "yes", w=7.9, h=9.0),
            _chk(H, 525.1, 358.1, 367.0, "no", w=7.9, h=9.0),
        ]
    }

    o["claim_accident_datetime"] = {
        "placements": [
            _center_seg(H, 392.0, 414.5, 117, 140, date_part="year"),
            _center_seg(H, 392.0, 414.5, 160, 190, date_part="month"),
            _center_seg(H, 392.0, 414.5, 212, 245, date_part="day"),
            _center_seg(H, 392.0, 414.5, 248, 300, date_part="hour"),
        ],
        "textOutput": {
            "mode": "segments",
            "valueKind": "datetime",
            "yearDigits": 2,
            "segments": [
                {"datePart": "year"},
                {"datePart": "month"},
                {"datePart": "day"},
                {"datePart": "hour"},
            ],
        },
    }
    o["claim_intake"] = {
        "placements": [
            _chk(H, 388.4, 399.5, 409.4, "new"),
            _chk(H, 450.6, 399.5, 409.4, "additional"),
        ]
    }
    o["claim_type"] = {
        "placements": [
            _chk(H, 91.9, 422.1, 432.0, "disease"),
            _chk(H, 169.5, 422.1, 432.0, "injury"),
            _chk(H, 247.0, 422.1, 432.0, "traffic"),
        ]
    }
    o["claim_treatment"] = {
        "placements": [
            _chk(H, 388.4, 422.1, 432.0, "inpatient"),
            _chk(H, 451.2, 422.1, 432.0, "outpatient"),
        ]
    }

    o["claim_description"] = {
        "placements": [_textarea_baseline(H, 437.2, 469.2, 125, 330, font=9)],
        "fieldTypeHint": "textarea",
    }
    half = (437.2 + 469.2) / 2
    o["claim_hospital_name"] = {"placements": [_text_row(H, 437.2, half, 405, 590)]}
    o["claim_hospital_department"] = {"placements": [_text_row(H, half, 469.2, 405, 590)]}

    o["claim_vehicle_number"] = {"placements": [_text_row(H, 469.2, 494.2, 125, 205, font=9)]}
    o["claim_vehicle_seat"] = {
        "placements": [
            _chk(H, 252.9, 477.0, 486.4, "driver", w=8, h=9),
            _chk(H, 291.0, 477.0, 486.4, "passenger", w=8, h=9),
            _chk(H, 329.2, 477.0, 486.4, "rear", w=8, h=9),
            _chk(H, 367.3, 477.0, 486.4, "walking", w=8, h=9),
        ]
    }
    o["claim_motorcycle"] = {
        "placements": [
            _chk(H, 494.8, 477.5, 486.4, "yes", w=7.9, h=9.0),
            _chk(H, 520.1, 477.5, 486.4, "no", w=7.9, h=9.0),
        ]
    }
    o["claim_auto_insurance"] = {
        "placements": [
            _chk(H, 137.1, 501.2, 511.1, "yes"),
            _chk(H, 192.2, 501.2, 511.1, "no"),
        ]
    }
    o["claim_auto_insurer"] = {"placements": [_text_row(H, 494.2, 515.5, 264, 305, font=9)]}
    o["claim_auto_manager"] = {"placements": [_text_row(H, 494.2, 515.5, 367, 417, font=9)]}
    o["claim_auto_phone"] = {"placements": [_text_row(H, 494.2, 515.5, 469, 518, font=9)]}

    o["claim_medical_aid"] = {
        "placements": [
            _chk(H, 285.5, 248.2, 258.1, "yes"),
            _chk(H, 325.8, 248.2, 258.1, "no"),
        ]
    }
    o["claim_group_insurance"] = {
        "placements": [
            _chk(H, 467.1, 248.2, 258.1, "yes"),
            _chk(H, 507.5, 248.2, 258.1, "no"),
        ]
    }

    cov = [
        (84.7, 310.4, "actual_medical"),
        (137.6, 310.4, "hospital_daily"),
        (182.4, 310.4, "diagnosis"),
        (219.1, 310.4, "surgery"),
        (257.5, 310.4, "disability"),
        (303.9, 310.4, "death"),
        (334.2, 310.4, "other"),
    ]
    o["claim_coverage"] = {
        "placements": [_chk(H, x, 522.3, 531.2, v, w=7.9, h=9.0) for x, _b, v in cov]
    }
    othe = [
        (84.8, 287.4, "samsung_fire"),
        (127.6, 287.4, "samsung_life"),
        (165.3, 287.4, "hyundai_marine"),
        (202.3, 287.4, "hanwha"),
        (237.5, 287.4, "kb_insurance"),
        (280.3, 287.4, "meritz"),
        (323.1, 287.4, "heungkuk"),
        (365.8, 287.4, "other"),
    ]
    o["claim_other_insurance"] = {
        "placements": [_chk(H, x, 545.3, 554.2, v, w=7.9, h=9.0) for x, _b, v in othe]
    }

    o["payment_bank_name"] = {"placements": [_text_row(H, 613.2, 635.8, 80, 188)]}
    o["payment_account_number"] = {
        "placements": [_text_row(H, 613.2, 635.8, 235, 432)],
        "clearTextOutput": True,
    }
    o["payment_account_holder"] = {"placements": [_text_row(H, 613.2, 635.8, 470, 590)]}
    o["claim_auto_debit"] = {
        "placements": [_chk(H, 135.9, 597.4, 606.4, "yes")],
    }

    o["claim_written_date"] = {
        "placements": [
            _center_seg(H, 698.8, 721.4, 116, 140, date_part="year"),
            _center_seg(H, 698.8, 721.4, 160, 185, date_part="month"),
            _center_seg(H, 698.8, 721.4, 205, 231, date_part="day"),
        ],
        "textOutput": {
            "mode": "segments",
            "valueKind": "date",
            "yearDigits": 2,
            "segments": [{"datePart": "year"}, {"datePart": "month"}, {"datePart": "day"}],
        },
    }
    o["claim_applicant_name"] = {
        "placements": [
            {
                "page": 0,
                "x": 375,
                "y": _y_bottom(H, 721.4),
                "width": 77,
                "height": round(721.4 - 698.8, 2),
                "fontSize": FONT,
                "align": "center",
            }
        ]
    }
    o["signature_insured"] = {
        "placements": [
            {
                "page": 0,
                "x": 495,
                "y": round(H - 721.4, 2),
                "width": 90,
                "height": 22,
                "fontSize": None,
                "align": "left",
            }
        ]
    }
    return o


MERITZ_SSN_PAIRS = [
    (231.9, 253.9),
    (255.9, 277.9),
    (279.9, 301.9),
    (303.9, 325.9),
    (327.9, 349.9),
    (351.9, 373.9),
    (388.9, 410.9),
    (412.9, 434.9),
    (436.9, 458.9),
    (460.9, 482.9),
    (484.9, 506.9),
    (508.9, 530.9),
    (532.9, 554.9),
]
MERITZ_PHONE_PAIRS = [
    (231.9, 253.9),
    (256.9, 278.9),
    (281.9, 303.9),
    (318.9, 340.9),
    (342.9, 364.9),
    (366.9, 388.9),
    (390.9, 412.9),
    (427.9, 449.9),
    (451.9, 473.9),
    (475.9, 497.9),
    (499.9, 521.9),
]
MERITZ_ACCT_PAIRS = [
    (80.9, 102.9),
    (104.9, 126.9),
    (128.9, 150.9),
    (152.9, 174.9),
    (176.9, 196.9),
    (198.9, 220.9),
    (222.9, 244.9),
    (246.9, 268.9),
    (270.9, 292.9),
    (294.9, 318.9),
    (320.9, 342.9),
    (344.9, 366.9),
    (368.9, 392.9),
    (394.9, 419.9),
    (421.9, 443.9),
    (445.9, 468.9),
]


def meritz_claim_coords_manual() -> dict[str, Any]:
    """meritz_p1_layout.txt SSOT — PDF y = H - top (baseline/하단은 필드별 규칙)."""
    H = MERITZ_H
    o: dict[str, Any] = {}
    F9 = 9

    o["contractor_name"] = {"placements": [_text_row(H, 94.9, 116.9, 90, 210)]}
    o["contractor_ssn"] = {
        "placements": _digit_boxes_lr(H, 94.9, 116.9, MERITZ_SSN_PAIRS),
        "textOutput": {"mode": "digits", "digitCount": 13, "valueKind": "digits_only", "digitAlign": "left"},
    }
    o["insured_name"] = {"placements": [_text_row(H, 121.9, 143.9, 90, 210)]}
    o["insured_ssn"] = {
        "placements": _digit_boxes_lr(H, 121.9, 143.9, MERITZ_SSN_PAIRS),
        "textOutput": {"mode": "digits", "digitCount": 13, "valueKind": "digits_only", "digitAlign": "left"},
    }
    o["claim_policy_number"] = {"placements": [_text_row(H, 148.9, 170.9, 97, 180)]}
    o["claim_workplace_name"] = {"placements": [_text_row(H, 148.9, 170.9, 424, 568)]}
    o["claim_medical_aid"] = {
        "placements": [
            _chk_box(H, 218, 230, 148.9, 165.9, "yes"),
            _chk_box(H, 290, 302, 148.9, 165.9, "no"),
        ]
    }
    o["claim_victim_name"] = {"placements": [_text_row(H, 174.0, 197.0, 90, 210)]}
    victim_phone = _digit_boxes_lr(H, 175.9, 197.0, MERITZ_PHONE_PAIRS[:11])
    for i, pl in enumerate(victim_phone):
        if i < 3:
            pl["sliceStart"], pl["sliceEnd"] = 0, 3
        elif i < 7:
            pl["sliceStart"], pl["sliceEnd"] = 3, 7
        else:
            pl["sliceStart"], pl["sliceEnd"] = 7, 11
    o["claim_victim_phone"] = {
        "placements": victim_phone,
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
    o["claim_notify_name"] = {"placements": [_text_row(H, 202.9, 224.9, 90, 210)]}
    notify_phone = _digit_boxes_lr(H, 202.9, 224.9, MERITZ_PHONE_PAIRS)
    for i, pl in enumerate(notify_phone):
        if i < 3:
            pl["sliceStart"], pl["sliceEnd"] = 0, 3
        elif i < 7:
            pl["sliceStart"], pl["sliceEnd"] = 3, 7
        else:
            pl["sliceStart"], pl["sliceEnd"] = 7, 11
    o["claim_notify_phone"] = {
        "placements": notify_phone,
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

    o["claim_notify_extra"] = {
        "placements": [
            _chk_box(H, 100, 108, 233, 241, "email"),
            _chk_box(H, 287, 295, 233, 241, "fax"),
            _chk_box(H, 424, 432, 233, 241, "phone"),
        ]
    }
    o["claim_notify_extra_email"] = {"placements": [_text_row(H, 233, 241, 135, 280, font=F9)]}
    o["claim_notify_extra_fax"] = {"placements": [_text_row(H, 233, 241, 332, 420, font=F9)]}
    o["claim_notify_extra_phone"] = {"placements": [_text_row(H, 233, 241, 470, 585, font=F9)]}

    o["claim_other_insurance_status"] = {
        "placements": [
            _chk_box(H, 334, 342, 277.5, 285.5, "yes"),
            _chk_box(H, 424, 432, 277.5, 285.5, "no"),
        ]
    }
    other_cos = [
        (64, "samsung_fire"),
        (110, "hyundai_marine"),
        (156, "db_insurance"),
        (202, "kb_insurance"),
        (241, "hanwha"),
        (287, "heungkuk"),
        (334, "lotte"),
        (379, "nh"),
        (424, "meritz"),
    ]
    o["claim_other_insurance"] = {
        "placements": [_chk(H, x, 293.5, 301.5, v, w=8, h=8) for x, v in other_cos]
    }
    o["claim_other_insurance_other"] = {"placements": [_text_row(H, 293.5, 301.5, 458, 562, font=F9)]}

    o["claim_type"] = {
        "placements": [
            _chk_box(H, 74, 98, 356, 376, "disease"),
            _chk_box(H, 209, 234, 356, 376, "injury"),
            _chk_box(H, 333, 358, 356, 376, "compensation"),
            _chk_box(H, 463, 488, 356, 376, "property"),
        ]
    }
    detail_xs = [77, 126.2, 175.3, 224.5, 273.7, 322.8, 372]
    detail_vals = ["inpatient", "outpatient", "surgery", "diagnosis", "death", "disability", "driver"]
    o["claim_treatment_detail"] = {
        "placements": [_chk(H, x, 385, 393, v, w=8, h=8) for x, v in zip(detail_xs, detail_vals)]
    }

    dt_pairs = (
        [(74.9, 96.9), (98.9, 120.9), (122.9, 144.9), (146.9, 168.9)]
        + [(185.9, 207.9), (209.9, 231.9)]
        + [(248.9, 270.9), (272.9, 294.9)]
        + [(311.9, 333.9), (335.9, 357.9)]
        + [(374.9, 396.9), (398.9, 420.9)]
    )
    dt_pls = _digit_boxes_lr(H, 401.9, 423.9, dt_pairs)
    part_map = (
        [("year", 0)]
        + [("year", 1)]
        + [("year", 2)]
        + [("year", 3)]
        + [("month", 0)]
        + [("month", 1)]
        + [("day", 0)]
        + [("day", 1)]
        + [("hour", 0)]
        + [("hour", 1)]
        + [("minute", 0)]
        + [("minute", 1)]
    )
    for pl, (part, ci) in zip(dt_pls, part_map):
        pl["datePart"] = part
        pl["charIndex"] = ci
    o["claim_accident_datetime"] = {
        "placements": dt_pls,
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
    o["claim_accident_ampm"] = {
        "placements": [
            _chk_box(H, 464.9, 486.9, 401.9, 423.9, "am"),
            _chk_box(H, 516.9, 538.9, 401.9, 423.9, "pm"),
        ]
    }

    o["claim_description"] = {
        "placements": [_textarea_baseline(H, 432, 458, 65, 310, font=F9)],
        "fieldTypeHint": "textarea",
    }
    o["claim_accident_place"] = {"placements": [_text_row(H, 432, 458, 356, 590, font=F9)]}
    o["claim_diagnosis"] = {"placements": [_text_row(H, 458, 480, 65, 310, font=F9)]}
    o["claim_hospital_name"] = {"placements": [_text_row(H, 458, 480, 356, 436, font=F9)]}
    o["claim_hospital_department"] = {"placements": [_text_row(H, 458, 480, 458, 554, font=F9)]}

    o["claim_motorcycle"] = {
        "placements": [
            _chk_box(H, 110, 118, 487, 495, "yes"),
            _chk_box(H, 145, 153, 487, 495, "no"),
        ]
    }
    o["claim_auto_insurance"] = {
        "placements": [
            _chk_box(H, 363, 371, 487, 495, "yes"),
            _chk_box(H, 404, 412, 487, 495, "no"),
        ]
    }
    o["claim_auto_insurer"] = {"placements": [_text_row(H, 480, 500, 527, 592, font=F9)]}
    o["claim_vehicle_number"] = {"placements": [_text_row(H, 502, 518, 105, 312, font=F9)]}
    o["claim_vehicle_seat"] = {
        "placements": [
            _chk(H, 363, 507, 515, "driver", w=8, h=8),
            _chk(H, 404, 507, 515, "passenger", w=8, h=8),
            _chk(H, 447, 507, 515, "rear", w=8, h=8),
            _chk(H, 492, 507, 515, "walking", w=8, h=8),
            _chk(H, 537, 507, 515, "other", w=8, h=8),
        ]
    }

    o["claim_intake_additional"] = {"placements": [_text_row(H, 522, 545, 65, 310, font=F9)]}
    o["claim_partial"] = {"placements": [_text_row(H, 520, 545, 356, 590, font=F9)], "fieldTypeHint": "text"}

    o["claim_auto_debit"] = {"placements": [_chk_box(H, 118, 143, 584, 599, "yes")]}

    o["payment_bank_name"] = {"placements": [_text_row(H, 612, 634, 66, 148, font=F9)]}
    o["payment_account_holder"] = {"placements": [_text_row(H, 612, 634, 188, 272, font=F9)]}
    o["payment_account_holder_ssn"] = {"placements": [_text_row(H, 612, 634, 311, 458, font=F9)]}
    o["payment_account_relation"] = {"placements": [_text_row(H, 612, 634, 507, 590, font=F9)]}
    acct_pls = _digit_boxes_lr(H, 636.9, 658.9, MERITZ_ACCT_PAIRS)
    o["payment_account_number"] = {
        "placements": acct_pls,
        "textOutput": {"mode": "digits", "digitCount": 16, "valueKind": "digits_only", "digitAlign": "left"},
    }

    o["claim_written_date"] = {
        "placements": [
            _center_seg(H, 759, 768, 130, 167, date_part="year"),
            _center_seg(H, 759, 768, 180, 200, date_part="month"),
            _center_seg(H, 759, 768, 211, 229, date_part="day"),
        ],
        "textOutput": {
            "mode": "segments",
            "valueKind": "date",
            "segments": [{"datePart": "year"}, {"datePart": "month"}, {"datePart": "day"}],
        },
    }
    o["claim_applicant_name"] = {
        "placements": [
            {
                "page": 0,
                "x": 405,
                "y": _y_bottom(H, 773),
                "width": 84,
                "height": 21,
                "fontSize": FONT,
                "align": "center",
            }
        ]
    }
    o["claim_guardian_name"] = {"placements": [_text_row(H, 753, 761, 276, 336, font=F9)]}
    o["signature_insured"] = {
        "placements": [
            {
                "page": 0,
                "x": 472,
                "y": round(H - 773, 2),
                "width": 84,
                "height": 22,
                "fontSize": None,
                "align": "left",
            }
        ]
    }
    return o


def _meritz_consent_agree(page: int, row: int, dis: tuple[float, float, float, float], ag: tuple[float, float, float, float]):
    x0d, x1d, topd, botd = dis
    x0a, x1a, topa, bota = ag
    wd = round(x1d - x0d, 2)
    hd = round(botd - topd, 2)
    wa = round(x1a - x0a, 2)
    ha = round(bota - topa, 2)
    fk = f"consent_p{page + 1}_agree_{row}"
    return fk, {
        "placements": [
            {
                **_chk(MERITZ_H, x0d, topd, botd, "disagree", w=wd, h=hd, page=page),
                "checkedValue": "disagree",
                "optionLabel": "동의하지 않음",
            },
            {
                **_chk(MERITZ_H, x0a, topa, bota, "agree", w=wa, h=ha, page=page),
                "checkedValue": "agree",
                "optionLabel": "동의함",
            },
        ],
        "dataMappingExtra": {"consentChoice": True},
    }


def _sig_box(H: float, page: int, x0: float, x1: float, top: float, bottom: float):
    return {
        "page": page,
        "x": round(x0 + 2, 2),
        "y": _y_bottom(H, bottom),
        "width": round(x1 - x0 - 4, 2),
        "height": round(max(12, bottom - top), 2),
        "fontSize": None,
        "align": "left",
    }


def meritz_consent_coords_manual() -> dict[str, Any]:
    """SSOT: /workspace/t907-qa/pdf/meritz_consent_layout.txt (sq □ bbox)."""
    out: dict[str, Any] = {}
    p0_rows = [
        ((349.3, 363.3, 275.7, 289.7), (475.7, 490.7, 275.8, 290.8)),
        ((348.7, 362.7, 346.7, 360.7), (475.7, 490.7, 346.8, 361.8)),
        ((348.0, 362.0, 437.7, 451.7), (475.7, 490.7, 437.8, 452.8)),
    ]
    p1_rows = [
        ((345.0, 359.0, 67.7, 81.7), (484.3, 499.3, 67.8, 82.8)),
        ((345.0, 359.0, 133.7, 147.7), (484.3, 499.3, 133.8, 148.8)),
        ((345.0, 359.0, 214.7, 228.7), (484.3, 499.3, 214.8, 229.8)),
        ((345.0, 359.0, 608.7, 622.7), (484.3, 499.3, 608.8, 623.8)),
        ((345.0, 359.0, 706.7, 720.7), (484.3, 499.3, 706.8, 721.8)),
    ]
    p2_rows = [
        ((345.0, 359.0, 221.7, 235.7), (484.3, 499.3, 222.8, 237.8)),
        ((345.0, 359.0, 274.7, 288.7), (484.3, 499.3, 274.8, 289.8)),
        ((345.0, 359.0, 356.7, 370.7), (484.3, 499.3, 356.8, 371.8)),
    ]
    for i, pair in enumerate(p0_rows, start=1):
        k, v = _meritz_consent_agree(0, i, pair[0], pair[1])
        out[k] = v
    for i, pair in enumerate(p1_rows, start=1):
        k, v = _meritz_consent_agree(1, i, pair[0], pair[1])
        out[k] = v
    for i, pair in enumerate(p2_rows, start=1):
        k, v = _meritz_consent_agree(2, i, pair[0], pair[1])
        out[k] = v

    page = 2
    H = MERITZ_H
    out["consent_p3_signatory_name"] = {
        "placements": [_text_row(H, 422.2, 432.2, 442, 502, page=page)],
        "dataMappingExtra": {"dataSourceType": "customer", "customerFieldKey": "name"},
    }
    out["consent_p3_guardian_1_name"] = {
        "placements": [_text_row(H, 479.2, 489.2, 442, 502, page=page)],
        "dataMappingExtra": {"dataSourceType": "manual"},
    }
    out["consent_p3_guardian_2_name"] = {
        "placements": [_text_row(H, 513.2, 523.2, 442, 502, page=page)],
        "dataMappingExtra": {"dataSourceType": "manual"},
    }
    out["consent_p3_signature_insured"] = {
        "placements": [_sig_box(H, page, 504.7, 540.7, 422.2, 432.2)],
    }
    out["consent_p3_signature_joint_custody"] = {
        "placements": [_sig_box(H, page, 227.1, 280.0, 496.2, 506.2)],
    }
    out["consent_p3_signature_guardian_1"] = {
        "placements": [_sig_box(H, page, 504.7, 540.7, 479.2, 489.2)],
    }
    out["consent_p3_signature_guardian_2"] = {
        "placements": [_sig_box(H, page, 504.7, 540.7, 513.2, 523.2)],
    }
    for prefix in ("p1", "p2"):
        for suffix in (
            "signature_insured",
            "signature_joint_custody",
            "signature_guardian_1",
            "signature_guardian_2",
        ):
            out[f"consent_{prefix}_{suffix}"] = {"placements": []}
    return out


def _text_row_center(H: float, top: float, bottom: float, x0: float, x1: float, *, font: float = FONT, page: int = 0):
    cx = (x0 + x1) / 2
    return {
        "page": page,
        "x": round(cx, 2),
        "y": _y_bottom(H, bottom),
        "width": round(x1 - x0, 2),
        "height": round(bottom - top, 2),
        "fontSize": font,
        "align": "center",
        "positionAnchor": "center",
    }


def _sig_box_center(H: float, page: int, x0: float, x1: float, top: float, bottom: float):
    cx = (x0 + x1) / 2
    return {
        "page": page,
        "x": round(cx, 2),
        "y": _y_bottom(H, bottom),
        "width": round(max(12, x1 - x0 - 4), 2),
        "height": round(max(12, bottom - top), 2),
        "fontSize": None,
        "align": "center",
        "positionAnchor": "center",
    }


def hyundai_consent_written_date_manual(H: float = HYUNDAI_H) -> dict[str, Any]:
    """4p 동의일자 — 래스터(463–477 top) + 연 4칸 균등(108–268pt)."""
    page = 3
    band_top, band_bottom = 463.0, 477.0
    y_center = round(H - (band_top + band_bottom) / 2, 2)
    year_step = (268 - 108) / 4
    placements: list[dict[str, Any]] = []
    for i in range(4):
        cx = round(108 + year_step * (i + 0.5), 2)
        placements.append(
            {
                "page": page,
                "x": cx,
                "y": y_center,
                "width": round(year_step, 2),
                "height": round(band_bottom - band_top + 2, 2),
                "fontSize": FONT,
                "align": "center",
                "positionAnchor": "center",
                "charIndex": i,
                "datePart": "year",
            }
        )
    for i, (cx, w) in enumerate([(293.65, 19.3), (353.65, 19.3)]):
        placements.append(
            {
                "page": page,
                "x": cx,
                "y": y_center,
                "width": w,
                "height": round(band_bottom - band_top + 2, 2),
                "fontSize": FONT,
                "align": "center",
                "positionAnchor": "center",
                "charIndex": i,
                "datePart": "month",
            }
        )
    for i, (cx, w) in enumerate([(397.65, 19.3), (467.65, 19.3)]):
        placements.append(
            {
                "page": page,
                "x": cx,
                "y": y_center,
                "width": w,
                "height": round(band_bottom - band_top + 2, 2),
                "fontSize": FONT,
                "align": "center",
                "positionAnchor": "center",
                "charIndex": i,
                "datePart": "day",
            }
        )
    return {
        "consent_p4_written_date": {
            "placements": placements,
            "textOutput": {
                "mode": "segments",
                "valueKind": "date",
                "yearDigits": 4,
                "segments": [
                    {"datePart": "year"},
                    {"datePart": "month"},
                    {"datePart": "day"},
                ],
            },
        }
    }


def hyundai_consent_last_page_manual(H: float = HYUNDAI_H) -> dict[str, Any]:
    """SSOT: hyundai_consent_layout.txt page 3 — 하단 본인·법정대리인 성명/서명."""
    page = 3
    return {
        "consent_p4_self_name": {
            "placements": [_text_row_center(H, 501.1, 513.81, 261.1, 339.3, page=page)],
            "dataMappingExtra": {"dataSourceType": "customer", "customerFieldKey": "name"},
        },
        "consent_p4_guardian_name": {
            "placements": [_text_row_center(H, 539.44, 551.39, 260.4, 338.7, page=page)],
            "dataMappingExtra": {"dataSourceType": "manual"},
        },
        "consent_p4_signature_insured": {
            "placements": [_sig_box_center(H, page, 421.7, 509.1, 501.1, 513.1)],
        },
        "consent_p4_signature_guardian": {
            "placements": [_sig_box_center(H, page, 421.7, 509.1, 539.44, 551.39)],
        },
    }


def hyundai_consent_header_manual(page: int, H: float = HYUNDAI_H) -> dict[str, Any]:
    """p2-5 각 페이지 상단 헤더 행 (top ≈ 88.6)."""
    row_top, row_bottom = 86.0, 102.0
    base = {
        f"consent_p{page + 1}_insured_name": {
            "placements": [_text_row(H, row_top, row_bottom, 83, 156, page=page)]
        },
        f"consent_p{page + 1}_insured_birth_gender": {
            "placements": [_text_row(H, row_top, row_bottom, 286, 412, page=page)]
        },
        f"consent_p{page + 1}_claim_number": {
            "placements": [_text_row(H, row_top, row_bottom, 466, 560, page=page)]
        },
    }
    return base


def merge_manual_coords(auto: dict[str, Any], manual: dict[str, Any]) -> dict[str, Any]:
    out = {**auto}
    out.update(manual)
    return out