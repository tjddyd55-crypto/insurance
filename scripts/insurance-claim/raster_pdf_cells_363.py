#!/usr/bin/env python3
"""Issue #363 — 점선 숫자 칸 래스터 검출 (PyMuPDF + numpy). pt 좌표, pdfplumber top 기준 밴드."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

import fitz  # pymupdf
import numpy as np

SCALE = 4
DARK_THRESH = 200
COL_RATIO = 0.25
SMOOTH_K = 5
CELL_W_DEFAULT = 19.3
MIN_CELL_W = 12.0
MAX_CELL_W = 28.0


@dataclass
class GrayPage:
    height_pt: float
    width_pt: float
    gray: np.ndarray  # (h_px, w_px) uint8
    scale: float

    @classmethod
    def from_pdf(cls, path: Path | str, page_index: int = 0) -> "GrayPage":
        doc = fitz.open(path)
        page = doc[page_index]
        scale = SCALE
        mat = fitz.Matrix(scale, scale)
        pix = page.get_pixmap(matrix=mat, colorspace=fitz.csGRAY, alpha=False)
        gray = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
        gp = cls(float(page.rect.height), float(page.rect.width), gray, scale)
        doc.close()
        return gp

    def band_slice(self, top_plumber: float, bottom_plumber: float, x0: float, x1: float) -> np.ndarray:
        y0 = int((self.height_pt - bottom_plumber) * self.scale)
        y1 = int((self.height_pt - top_plumber) * self.scale)
        x0p = int(x0 * self.scale)
        x1p = int(x1 * self.scale)
        return self.gray[y0 : y1 + 1, x0p : x1p]


def _smooth_col(col: np.ndarray) -> np.ndarray:
    if len(col) < SMOOTH_K:
        return col
    return np.convolve(col, np.ones(SMOOTH_K) / SMOOTH_K, mode="same")


def column_box_groups(
    band: np.ndarray,
    x_offset_pt: float,
    ratio: float = COL_RATIO,
    min_w: float = MIN_CELL_W,
    max_w: float = MAX_CELL_W,
) -> list[tuple[float, float]]:
    """밴드에서 열별 어두운 비율 > ratio 인 연속 구간 → (x0, x1) pt."""
    if band.size == 0:
        return []
    col = (band < DARK_THRESH).mean(axis=0)
    col = _smooth_col(col)
    mask = col > ratio
    groups: list[tuple[float, float]] = []
    i = 0
    n = len(mask)
    scale = SCALE
    while i < n:
        if not mask[i]:
            i += 1
            continue
        j = i
        while j < n and mask[j]:
            j += 1
        w_pt = (j - i) / scale
        if min_w <= w_pt <= max_w:
            groups.append((round(x_offset_pt + i / scale, 2), round(x_offset_pt + j / scale, 2)))
        i = j
    return groups


def stroke_x_positions(band: np.ndarray, x_offset_pt: float) -> list[float]:
    col = (band < DARK_THRESH).max(axis=0)
    pts = [x_offset_pt + i / SCALE for i in range(len(col)) if col[i]]
    clustered: list[float] = []
    for p in sorted(pts):
        if not clustered or p - clustered[-1] > 1.8:
            clustered.append(p)
        else:
            clustered[-1] = (clustered[-1] + p) / 2
    return clustered


def digit_boxes_from_band(
    gp: GrayPage,
    top_plumber: float,
    bottom_plumber: float,
    *,
    x0: float = 248.0,
    x1: float = 568.0,
    digit_count: int = 13,
    hyphen_near_x: float | None = None,
) -> list[tuple[float, float]]:
    """
    점선 칸 좌/우 경계. 우선 ratio 열묶음; 부족하면 stroke + 고정폭 보완.
  hyphen_near_x: 주민번호 '-' 근처 x (앞 6 / 뒤 7 분리 힌트)
    """
    band = gp.band_slice(top_plumber, bottom_plumber, x0, x1)
    boxes = column_box_groups(band, x0)
    if len(boxes) >= digit_count:
        return boxes[:digit_count]

    strokes = stroke_x_positions(band, x0)
    boxes = []
    i = 0
    while len(boxes) < digit_count and i < len(strokes):
        left = strokes[i]
        right: float | None = None
        for j in range(i + 1, min(i + 6, len(strokes))):
            d = strokes[j] - left
            if MIN_CELL_W - 4 <= d <= MAX_CELL_W + 2:
                right = strokes[j]
                i = j + 1
                break
        if right is None:
            right = left + CELL_W_DEFAULT
            i += 1
        if hyphen_near_x and len(boxes) == 6 and right < hyphen_near_x + 8:
            right = max(right, hyphen_near_x - 2)
        boxes.append((round(left, 2), round(right, 2)))

    if len(boxes) < digit_count:
        # 균등 간격 폴백 (검출 부족 시 — QA 로그용)
        span = x1 - x0 - 40
        step = span / max(1, digit_count - 1)
        start = x0 + 6
        boxes = [
            (round(start + i * step, 2), round(start + i * step + CELL_W_DEFAULT, 2))
            for i in range(digit_count)
        ]
    return boxes[:digit_count]


def search_best_digit_band(
    gp: GrayPage,
    anchor_top: float,
    reference_lefts: Iterable[float],
    *,
    search: int = 28,
    band_h: int = 18,
    x0: float = 248.0,
    x1: float = 568.0,
) -> tuple[float, float, list[tuple[float, float]]]:
    """앵커 라벨 아래 밴드 위치를 슬라이드하며 reference 좌측과 매칭 점수 최대."""
    refs = list(reference_lefts)
    best_score = -1
    best: tuple[float, float, list[tuple[float, float]]] = (
        anchor_top,
        anchor_top + band_h,
        [],
    )
    for t0 in range(int(anchor_top - 6), int(anchor_top + search)):
        t1 = t0 + band_h
        boxes = digit_boxes_from_band(gp, t0, t1, x0=x0, x1=x1, digit_count=len(refs))
        score = 0
        for ref_l, (bx0, _) in zip(refs, boxes):
            if abs(bx0 - ref_l) <= 1.0:
                score += 2
            elif abs(bx0 - ref_l) <= 2.0:
                score += 1
        if score > best_score:
            best_score = score
            best = (float(t0), float(t1), boxes)
    return best


def box_centers_to_placements(
    boxes: list[tuple[float, float]],
    page: int,
    gp: GrayPage,
    band_top: float,
    band_bottom: float,
    font_size: float = 11,
) -> list[dict]:
    """칸 중심 = digits placement (positionAnchor center)."""
    mid_top = (band_top + band_bottom) / 2
    y_bottom_pdf = gp.height_pt - mid_top
    placements: list[dict] = []
    for i, (x0, x1) in enumerate(boxes):
        cx = (x0 + x1) / 2
        w = max(10.0, x1 - x0)
        h = max(12.0, band_bottom - band_top + 2)
        placements.append(
            {
                "page": page,
                "x": round(cx, 2),
                "y": round(y_bottom_pdf, 2),
                "width": round(w, 2),
                "height": round(h, 2),
                "fontSize": font_size,
                "align": "center",
                "positionAnchor": "center",
                "charIndex": i,
            }
        )
    return placements


HYUNDAI_SSN_LEFTS = [
    254.5,
    278.5,
    302.2,
    326.0,
    350.0,
    373.8,
    401.5,
    425.2,
    449.2,
    473.0,
    496.8,
    520.8,
    544.5,
]
HYUNDAI_SSN_RIGHTS = [
    273.8,
    297.8,
    321.5,
    345.2,
    369.2,
    393.0,
    420.8,
    444.5,
    468.5,
    492.2,
    516.0,
    539.8,
    563.8,
]
HYUNDAI_PHONE_BOXES = [
    (254.5, 273.8),
    (278.0, 297.2),
    (301.8, 321.0),
    (332.2, 351.5),
    (356.2, 375.5),
    (380.0, 399.2),
    (403.8, 423.0),
    (433.8, 453.0),
    (457.8, 477.0),
    (481.5, 500.8),
    (505.2, 524.5),
]


def validated_boxes_from_reference(
    lefts: list[float], rights: list[float]
) -> list[tuple[float, float]]:
    return [(round(l, 2), round(r, 2)) for l, r in zip(lefts, rights)]