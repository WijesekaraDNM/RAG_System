"""Extract a small, safe presentation profile from an uploaded CV."""
from collections import Counter
from pathlib import Path
import re

import docx
import pymupdf

DEFAULT_FORMAT_PROFILE = {
    "version": 1,
    "page_width_pt": 595.28,
    "page_height_pt": 841.89,
    "margin_top_pt": 42.0,
    "margin_bottom_pt": 42.0,
    "margin_left_pt": 48.0,
    "margin_right_pt": 48.0,
    "font_family": "Arial",
    "accent_color": "#1b314f",
    "text_color": "#2d3644",
    "name_color": "#1b314f",
    "header_alignment": "center",
}

_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_ALLOWED_FONTS = {
    "arial": "Arial",
    "aptos": "Aptos",
    "calibri": "Calibri",
    "cambria": "Cambria",
    "georgia": "Georgia",
    "helvetica": "Helvetica",
    "times new roman": "Times New Roman",
    "liberation sans": "Arial",
    "liberation serif": "Times New Roman",
}


def normalize_format_profile(value: object) -> dict:
    """Validate stored format tokens and fill absent values with safe defaults."""
    profile = dict(DEFAULT_FORMAT_PROFILE)
    if not isinstance(value, dict):
        return profile
    for key in ("page_width_pt", "page_height_pt", "margin_top_pt", "margin_bottom_pt", "margin_left_pt", "margin_right_pt"):
        candidate = value.get(key)
        if isinstance(candidate, (int, float)) and 0 < candidate < 2000:
            profile[key] = float(candidate)
    width = profile["page_width_pt"]
    height = profile["page_height_pt"]
    if profile["margin_left_pt"] + profile["margin_right_pt"] >= width * 0.6:
        profile["margin_left_pt"] = profile["margin_right_pt"] = width * 0.08
    if profile["margin_top_pt"] + profile["margin_bottom_pt"] >= height * 0.6:
        profile["margin_top_pt"] = profile["margin_bottom_pt"] = height * 0.06
    for key in ("margin_left_pt", "margin_right_pt"):
        profile[key] = min(profile[key], width * 0.25)
    for key in ("margin_top_pt", "margin_bottom_pt"):
        profile[key] = min(profile[key], height * 0.25)
    for key in ("accent_color", "text_color", "name_color"):
        candidate = value.get(key)
        if isinstance(candidate, str) and _COLOR_RE.fullmatch(candidate):
            profile[key] = candidate.lower()
    font = value.get("font_family")
    if isinstance(font, str):
        profile["font_family"] = _ALLOWED_FONTS.get(font.casefold().strip(), "Arial")
    alignment = value.get("header_alignment")
    if alignment in {"left", "center", "right"}:
        profile["header_alignment"] = alignment
    profile["version"] = 1
    return profile


def _hex_from_rgb(color: int) -> str:
    return f"#{(color >> 16) & 255:02x}{(color >> 8) & 255:02x}{color & 255:02x}"


def _is_accent(color: str) -> bool:
    return color != "#000000" and color != "#111111" and color != "#222222" and color != "#333333"


def _profile_from_pdf(path: Path) -> dict:
    profile = dict(DEFAULT_FORMAT_PROFILE)
    with pymupdf.open(path) as pdf:
        if not pdf:
            return profile
        page = pdf[0]
        rect = page.rect
        profile["page_width_pt"] = float(rect.width)
        profile["page_height_pt"] = float(rect.height)
        text_dict = page.get_text("dict")
        spans: list[dict] = []
        text_boxes: list[tuple[float, float, float, float]] = []
        first_header_bbox = None
        for block in text_dict.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                line_spans = [span for span in line.get("spans", []) if span.get("text", "").strip()]
                for span in line_spans:
                    spans.append(span)
                    text_boxes.append(tuple(span["bbox"]))
                if line_spans and first_header_bbox is None:
                    bbox = line.get("bbox")
                    if bbox and bbox[1] < rect.height * 0.3:
                        first_header_bbox = tuple(bbox)
        if text_boxes:
            profile["margin_left_pt"] = min(72.0, max(24.0, min(box[0] for box in text_boxes)))
            profile["margin_right_pt"] = min(72.0, max(24.0, rect.width - max(box[2] for box in text_boxes)))
            profile["margin_top_pt"] = min(72.0, max(24.0, min(box[1] for box in text_boxes)))
            profile["margin_bottom_pt"] = min(72.0, max(24.0, rect.height - max(box[3] for box in text_boxes)))
        if spans:
            fonts = Counter()
            for span in spans:
                family = re.sub(r"^[A-Z]{6}\+", "", span.get("font", ""))
                family = re.sub(r"[-,].*$", "", family).casefold().strip()
                if family in _ALLOWED_FONTS:
                    fonts[_ALLOWED_FONTS[family]] += max(1, len(span.get("text", "")))
            if fonts:
                profile["font_family"] = fonts.most_common(1)[0][0]
            heading_spans = [span for span in spans if span.get("text", "").strip().isupper() and len(span.get("text", "").strip()) > 2]
            accent_candidates = []
            for span in heading_spans:
                color = _hex_from_rgb(int(span.get("color", 0)))
                if _is_accent(color):
                    accent_candidates.append(color)
            if accent_candidates:
                profile["accent_color"] = Counter(accent_candidates).most_common(1)[0][0]
            prominent = max(spans, key=lambda span: float(span.get("size", 0)))
            name_color = _hex_from_rgb(int(prominent.get("color", 0)))
            if _is_accent(name_color):
                profile["name_color"] = name_color
            if first_header_bbox:
                center = (first_header_bbox[0] + first_header_bbox[2]) / 2
                delta = abs(center - rect.width / 2) / max(rect.width, 1)
                profile["header_alignment"] = "center" if delta < 0.12 else "left"
    return normalize_format_profile(profile)


def _profile_from_docx(path: Path) -> dict:
    profile = dict(DEFAULT_FORMAT_PROFILE)
    document = docx.Document(path)
    if document.sections:
        section = document.sections[0]
        to_points = 1 / 12700
        profile.update({
            "page_width_pt": float(section.page_width * to_points),
            "page_height_pt": float(section.page_height * to_points),
            "margin_top_pt": float(section.top_margin * to_points),
            "margin_bottom_pt": float(section.bottom_margin * to_points),
            "margin_left_pt": float(section.left_margin * to_points),
            "margin_right_pt": float(section.right_margin * to_points),
        })
    font_weights: Counter[str] = Counter()
    heading_colors: list[str] = []
    prominent = None
    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        for run in paragraph.runs:
            if not run.text.strip():
                continue
            font_name = (run.font.name or "").casefold().strip()
            if font_name in _ALLOWED_FONTS:
                font_weights[_ALLOWED_FONTS[font_name]] += len(run.text)
            size = float(run.font.size.pt) if run.font.size else 0
            if prominent is None or size > prominent[0]:
                prominent = (size, run.font.color.rgb)
            is_heading = "heading" in (paragraph.style.name or "").casefold() or (text.isupper() and len(text) > 2)
            color = run.font.color.rgb
            if is_heading and color and str(color) != "000000":
                heading_colors.append(f"#{color}")
    if font_weights:
        profile["font_family"] = font_weights.most_common(1)[0][0]
    if heading_colors:
        profile["accent_color"] = Counter(heading_colors).most_common(1)[0][0].lower()
    if prominent and prominent[1]:
        color = f"#{prominent[1]}".lower()
        if _is_accent(color):
            profile["name_color"] = color
    if document.paragraphs:
        alignment = document.paragraphs[0].alignment
        if alignment == 0:
            profile["header_alignment"] = "left"
        elif alignment == 2:
            profile["header_alignment"] = "right"
        elif alignment == 1:
            profile["header_alignment"] = "center"
    return normalize_format_profile(profile)


def extract_format_profile(path: str | Path) -> dict:
    """Analyze PDF/DOCX formatting without retaining or executing document content."""
    source = Path(path)
    if source.suffix.casefold() == ".pdf":
        return _profile_from_pdf(source)
    if source.suffix.casefold() == ".docx":
        return _profile_from_docx(source)
    return normalize_format_profile(None)
