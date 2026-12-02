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
            _center_seg(H, 392.0, 414.5, 270, 302, date_part="hour"),
            _center_seg(H, 392.0, 414.5, 290, 312, date_part="minute"),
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
        "placements": [_text_row(H, 437.2, 469.2, 125, 330, font=FONT)],
        "fieldTypeHint": "textarea",
    }
    half = (437.2 + 469.2) / 2
    o["claim_hospital_name"] = {"placements": [_text_row(H, 437.2, half, 405, 590)]}
    o["claim_hospital_department"] = {"placements": [_text_row(H, half, 469.2, 405, 590)]}

    o["claim_vehicle_number"] = {"placements": [_text_row(H, 469.2, 494.2, 125, 210)]}
    o["claim_vehicle_seat"] = {"placements": [_text_row(H, 469.2, 494.2, 270, 400)]}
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
    o["claim_auto_insurer"] = {"placements": [_text_row(H, 494.2, 515.5, 125, 250)]}
    o["claim_auto_manager"] = {"placements": [_text_row(H, 494.2, 515.5, 260, 380)]}
    o["claim_auto_phone"] = {"placements": [_text_row(H, 494.2, 515.5, 390, 520)]}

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
            _center_seg(H, 698.8, 721.4, 116, 139, date_part="year"),
            _center_seg(H, 698.8, 721.4, 160, 185, date_part="month"),
            _center_seg(H, 698.8, 721.4, 205, 231, date_part="day"),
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
                "y": _y_bottom(H, 721.4),
                "width": 88,
                "height": round(721.4 - 698.8, 2),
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
    H = MERITZ_H
    o: dict[str, Any] = {}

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
    o["claim_policy_number"] = {"placements": [_text_row(H, 62, 92.5, 97, 180)]}
    o["claim_workplace_name"] = {"placements": [_text_row(H, 148.9, 170.9, 424, 568)]}
    o["claim_medical_aid"] = {
        "placements": [
            _chk(H, 220, 148.9, 158.9, "yes"),
            _chk(H, 290, 148.9, 158.9, "no"),
        ]
    }
    o["claim_victim_name"] = {"placements": [_text_row(H, 175.9, 197.0, 90, 210)]}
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
    o["claim_notify_extra_email"] = {"placements": [_text_row(H, 233, 241, 135, 295)]}
    o["claim_notify_extra_fax"] = {"placements": [_text_row(H, 233, 241, 332, 430)]}
    o["claim_notify_extra_phone"] = {"placements": [_text_row(H, 233, 241, 470, 590)]}

    # datetime with datePart metadata
    year_pls = _digit_boxes_lr(H, 401.9, 423.9, [(74.9, 96.9), (98.9, 120.9), (122.9, 144.9), (146.9, 168.9)])
    month_pls = _digit_boxes_lr(H, 401.9, 423.9, [(185.9, 207.9), (209.9, 231.9)])
    day_pls = _digit_boxes_lr(H, 401.9, 423.9, [(248.9, 270.9), (272.9, 294.9)])
    hour_pls = _digit_boxes_lr(H, 401.9, 423.9, [(311.9, 333.9), (335.9, 357.9)])
    min_pls = _digit_boxes_lr(H, 401.9, 423.9, [(374.9, 396.9), (398.9, 420.9)])
    for pl in year_pls:
        pl["datePart"] = "year"
    for pl in month_pls:
        pl["datePart"] = "month"
    for pl in day_pls:
        pl["datePart"] = "day"
    for pl in hour_pls:
        pl["datePart"] = "hour"
    for i, pl in enumerate(min_pls):
        pl["datePart"] = "minute"
        pl["charIndex"] = i
    o["claim_accident_datetime"] = {
        "placements": year_pls + month_pls + day_pls + hour_pls + min_pls,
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
            _chk(H, 464.9, 401.9, 423.9, "am", w=22, h=22),
            _chk(H, 516.9, 401.9, 423.9, "pm", w=22, h=22),
        ]
    }

    o["payment_bank_name"] = {"placements": [_text_row(H, 27, 63, 66, 148)]}
    o["payment_account_holder"] = {"placements": [_text_row(H, 152, 184, 188, 276)]}
    o["payment_account_holder_ssn"] = {"placements": [_text_row(H, 280, 301, 330, 455)]}
    o["payment_account_relation"] = {"placements": [_text_row(H, 461.8, 503.8, 507, 590)]}
    acct_pls = _digit_boxes_lr(H, 636.9, 658.9, MERITZ_ACCT_PAIRS)
    o["payment_account_number"] = {
        "placements": acct_pls,
        "textOutput": {"mode": "digits", "digitCount": 16, "valueKind": "digits_only", "digitAlign": "left"},
    }

    o["claim_written_date"] = {
        "placements": [
            _center_seg(H, 98, 127, 120, 169.6, date_part="year"),
            _center_seg(H, 98, 127, 175, 201.6, date_part="month"),
            _center_seg(H, 98, 127, 208, 230.7, date_part="day"),
        ],
        "textOutput": {
            "mode": "segments",
            "valueKind": "date",
            "segments": [{"datePart": "year"}, {"datePart": "month"}, {"datePart": "day"}],
        },
    }
    o["claim_applicant_name"] = {"placements": [_text_row(H, 397, 413, 440, 500)]}
    o["signature_insured"] = {
        "placements": [
            {
                "page": 0,
                "x": 540,
                "y": _y_bottom(H, 523),
                "width": 48,
                "height": 26,
                "fontSize": None,
                "align": "left",
            }
        ]
    }
    return o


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