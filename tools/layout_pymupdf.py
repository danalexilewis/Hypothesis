#!/usr/bin/env python3
"""Emit a LayoutDocument JSON object for one PDF.

PyMuPDF labels the regions. Poppler's word boxes supply the text, so a region
is copied from the PDF text layer. No OCR and no network. A hyphen is removed
only across a line break between consecutive Poppler words.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import pymupdf

KIND = {
    "page-header": "header",
    "page-footer": "footer",
    "section-header": "heading",
    "title": "title",
    "text": "body",
    "list-item": "body",
    "formula": "body",
    "footnote": "body",
    "table": "table",
    "picture": "figure",
    "caption": "caption",
}

PAGE_RE = re.compile(r"<page\b[^>]*>(.*?)</page>", re.S)
WORD_RE = re.compile(
    r'<word xMin="([^"]+)" yMin="([^"]+)" xMax="([^"]+)" yMax="([^"]+)">([^<]*)</word>'
)


@dataclass
class Word:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    position: int

    @property
    def cx(self) -> float:
        return (self.x0 + self.x1) / 2

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("pdf")
    parser.add_argument("--figures", required=True)
    args = parser.parse_args()
    pdf_path = Path(args.pdf)
    figure_dir = Path(args.figures)
    figure_dir.mkdir(parents=True, exist_ok=True)

    words_by_page = poppler_words(pdf_path)
    document = pymupdf.open(pdf_path)
    try:
        raw = document.to_json(use_ocr=False)
    except TypeError:
        raw = document.to_json()
    payload = json.loads(raw) if isinstance(raw, str) else raw

    regions: list[dict] = []
    title: str | None = None
    for page_dump in payload.get("pages") or []:
        number = int(page_dump.get("page_number") or 0)
        if number < 1:
            continue
        page = document[number - 1]
        words = words_by_page.get(number, [])
        boxes = list(page_dump.get("boxes") or [])
        claims = claim_words(words, boxes)
        figure_n = 0
        for index, box in enumerate(boxes):
            kind = KIND.get(str(box.get("boxclass") or ""))
            if kind is None:
                continue
            if kind == "figure":
                figure_n += 1
                saved = save_figure(page, box, figure_dir, number, figure_n)
                regions.append(
                    {
                        "kind": "figure",
                        "page": number,
                        "text": "",
                        "image": f"figures/p{number}-{figure_n}.png" if saved else None,
                    }
                )
                continue
            if kind == "table":
                rows = table_from_words(box, claims.get(("cell", index), {}))
                if not rows:
                    leftover = render_words(claims.get(("box", index), []))
                    if leftover:
                        regions.append({"kind": "body", "page": number, "text": leftover})
                    continue
                regions.append({"kind": "table", "page": number, "text": "", "rows": rows})
                continue
            text = render_words(claims.get(("box", index), []))
            if kind == "title" and text and title is None:
                title = " ".join(text.split())
            if not text:
                continue
            regions.append({"kind": kind, "page": number, "text": text})

    # A page with no usable text is kept as a picture so that it is never silently blank.
    page_images: list[int] = []
    for number in range(1, document.page_count + 1):
        page = document[number - 1]
        if not needs_page_image(page, words_by_page.get(number, [])):
            continue
        page.get_pixmap(dpi=150, colorspace=pymupdf.csRGB, alpha=False).save(figure_dir / f"p{number}-0.png")
        regions = [region for region in regions if not (region["page"] == number and region["kind"] == "figure")]
        regions.append({"kind": "figure", "page": number, "text": "", "image": f"figures/p{number}-0.png"})
        page_images.append(number)

    version = pymupdf.version[0] if isinstance(pymupdf.version, tuple) else str(pymupdf.version)
    json.dump(
        {"tool": "pymupdf", "version": str(version), "title": title, "regions": regions, "pageImages": page_images},
        sys.stdout,
        # Embedded Windows Python may use a legacy encoding when stdout is a pipe.
        ensure_ascii=True,
    )
    sys.stdout.write("\n")
    document.close()


def needs_page_image(page: pymupdf.Page, words: list[Word]) -> bool:
    letters = sum(character.isalnum() for word in words for character in word.text)
    images = [pymupdf.Rect(image["bbox"]) & page.rect for image in page.get_image_info()]
    if letters < 40:
        return bool(images) or bool(page.get_drawings())
    # A scan with a stamped header or watermark still has some text of its own.
    area = page.rect.width * page.rect.height
    return letters < 200 and any(image.width * image.height >= 0.8 * area for image in images)


def poppler_words(pdf: Path) -> dict[int, list[Word]]:
    result = subprocess.run(
        ["pdftotext", "-bbox-layout", "-enc", "UTF-8", str(pdf), "-"],
        check=True,
        capture_output=True,
    )
    xml = result.stdout.decode("utf-8", errors="replace")
    pages: dict[int, list[Word]] = {}
    for number, body in enumerate(PAGE_RE.findall(xml), start=1):
        words: list[Word] = []
        for x0, y0, x1, y1, text in WORD_RE.findall(body):
            value = html.unescape(text).strip()
            if not value:
                continue
            words.append(Word(float(x0), float(y0), float(x1), float(y1), value, len(words)))
        pages[number] = words
    return pages


def claim_words(words: list[Word], boxes: list[dict]) -> dict[tuple, list[Word]]:
    """Give each word to the smallest layout box, and inside a table to its cell."""
    targets: list[tuple[tuple, pymupdf.Rect, float]] = []
    for index, box in enumerate(boxes):
        kind = KIND.get(str(box.get("boxclass") or ""))
        rect = box_rect(box)
        if kind is None or rect is None:
            continue
        if kind == "table":
            for cell in cell_rects(box):
                targets.append((("cell", index, cell[0], cell[1]), cell[2], cell[2].width * cell[2].height))
        targets.append((("box", index), rect, rect.width * rect.height))
    targets.sort(key=lambda item: item[2])
    claimed: dict[tuple, list[Word]] = {}
    for word in words:
        for key, rect, _area in targets:
            if contains(rect, word):
                claimed.setdefault(key, []).append(word)
                break
    # Group a table's cells under one key: ("cell", box_index) -> {(row, col): words}
    grouped: dict[tuple, list[Word] | dict] = {}
    for key, owned in claimed.items():
        if key[0] == "cell":
            grouped.setdefault(("cell", key[1]), {})[(key[2], key[3])] = owned
        else:
            grouped[key] = owned
    return grouped


def cell_rects(box: dict) -> list[tuple[int, int, pymupdf.Rect]]:
    table = box.get("table") or {}
    cells = table.get("cells") or []
    found: list[tuple[int, int, pymupdf.Rect]] = []
    for row_index, row in enumerate(cells):
        if not isinstance(row, list):
            continue
        for col_index, cell in enumerate(row):
            rect = coords_rect(cell)
            if rect is not None:
                found.append((row_index, col_index, rect))
    return found


def table_from_words(box: dict, cells: dict) -> list[list[str]]:
    if not isinstance(cells, dict) or not cells:
        return []
    width = max(col for _row, col in cells) + 1
    height = max(row for row, _col in cells) + 1
    rows: list[list[str]] = []
    for row_index in range(height):
        row = [flat_text(cells.get((row_index, col_index), [])) for col_index in range(width)]
        if any(row):
            rows.append(row)
    return rows


def render_words(words: list[Word]) -> str:
    columns = split_columns(words)
    return "\n\n".join(part for part in (render_column(column) for column in columns) if part)


def split_columns(words: list[Word]) -> list[list[Word]]:
    """Read the left side of a wide gutter before the right side."""
    lines = cluster_lines(words)
    centers: list[float] = []
    for line in lines:
        for left, right in zip(line, line[1:]):
            gap = right.x0 - left.x1
            if gap > 40:
                centers.append((left.x1 + right.x0) / 2)
    if len(centers) < 2:
        return [words]
    centers.sort()
    gutter = centers[len(centers) // 2]
    left = [word for word in words if word.cx < gutter]
    right = [word for word in words if word.cx >= gutter]
    if len(left) < 2 or len(right) < 2:
        return [words]
    return [left, right]


def render_column(words: list[Word]) -> str:
    lines = cluster_lines(words)
    if not lines:
        return ""
    paragraphs: list[list[Word]] = [lines[0]]
    for line in lines[1:]:
        previous = paragraphs[-1]
        gap = line[0].y0 - max(word.y1 for word in previous)
        height = max(max(word.y1 for word in previous) - min(word.y0 for word in previous), 1.0)
        if can_join(previous[-1], line[0]):
            previous[-1] = Word(
                previous[-1].x0,
                previous[-1].y0,
                line[0].x1,
                line[0].y1,
                previous[-1].text[:-1] + line[0].text,
                previous[-1].position,
            )
            previous.extend(line[1:])
            continue
        if gap > 0.55 * height:
            paragraphs.append(line)
        else:
            previous.extend(line)
    return "\n\n".join(" ".join(word.text for word in paragraph) for paragraph in paragraphs if paragraph)


def flat_text(words: list[Word]) -> str:
    lines = cluster_lines(words)
    parts: list[str] = []
    for index, line in enumerate(lines):
        text = " ".join(word.text for word in line)
        if index and can_join(lines[index - 1][-1], line[0]):
            parts[-1] = parts[-1][:-1] + text
        elif text:
            parts.append(text)
    return " ".join(parts)


def cluster_lines(words: list[Word]) -> list[list[Word]]:
    ordered = sorted(words, key=lambda word: (word.y0, word.x0))
    lines: list[list[Word]] = []
    for word in ordered:
        if lines and overlaps_line(lines[-1], word):
            lines[-1].append(word)
        else:
            lines.append([word])
    for line in lines:
        line.sort(key=lambda word: word.x0)
    return lines


def overlaps_line(line: list[Word], word: Word) -> bool:
    # Poppler's word boxes on some journal PDFs are much taller than the glyph,
    # so vertical overlap merges two real lines. The top of the box tracks the line.
    y0 = sum(item.y0 for item in line) / len(line)
    return abs(word.y0 - y0) <= 2.5


def can_join(left: Word, right: Word) -> bool:
    # A layout box can skip a column or a footnote in Poppler order. Keep
    # the original tokens then, or the page verifier will drop the paragraph.
    return (
        right.position == left.position + 1
        and left.text.endswith("-")
        and len(left.text) > 1
        and left.text[-2].isalpha()
        and "/" not in left.text
        and right.text[0].isascii()
        and right.text[0].islower()
    )


def contains(rect: pymupdf.Rect, word: Word, pad: float = 1.0) -> bool:
    return rect.x0 - pad <= word.cx <= rect.x1 + pad and rect.y0 - pad <= word.cy <= rect.y1 + pad


def box_rect(box: dict) -> pymupdf.Rect | None:
    return coords_rect((box.get("x0"), box.get("y0"), box.get("x1"), box.get("y1")))


def coords_rect(value: object) -> pymupdf.Rect | None:
    if not isinstance(value, (list, tuple)) or len(value) < 4:
        return None
    try:
        rect = pymupdf.Rect(float(value[0]), float(value[1]), float(value[2]), float(value[3]))
    except (TypeError, ValueError):
        return None
    if rect.is_empty or rect.is_infinite:
        return None
    return rect


def save_figure(page: pymupdf.Page, box: dict, figure_dir: Path, page_number: int, index: int) -> bool:
    rect = box_rect(box)
    if rect is None:
        return False
    clip = rect & page.rect
    if clip.is_empty or clip.width < 2 or clip.height < 2:
        return False
    pixmap = page.get_pixmap(clip=clip, dpi=120, colorspace=pymupdf.csRGB, alpha=False)
    target = figure_dir / f"p{page_number}-{index}.png"
    pixmap.save(target)
    return target.is_file() and target.stat().st_size > 8


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"layout_pymupdf: {error}", file=sys.stderr)
        sys.exit(1)
