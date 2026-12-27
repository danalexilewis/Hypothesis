#!/usr/bin/env python3
"""Emit a LayoutDocument JSON object for one PDF.

Docling's standard layout model and TableFormer label the regions. The PDF
backend's text layer supplies the words. OCR, picture description, chart
extraction, and formula VLMs stay off. No network after the local models load.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

import pymupdf
from docling.datamodel.base_models import InputFormat
from docling.datamodel.pipeline_options import PdfPipelineOptions
from docling.document_converter import DocumentConverter, PdfFormatOption
from docling_core.types.doc import DocItemLabel
from docling_core.types.doc.document import PictureItem, TableItem

KIND = {
    DocItemLabel.TITLE: "title",
    DocItemLabel.SECTION_HEADER: "heading",
    DocItemLabel.TEXT: "body",
    DocItemLabel.PARAGRAPH: "body",
    DocItemLabel.LIST_ITEM: "body",
    DocItemLabel.FOOTNOTE: "body",
    DocItemLabel.FORMULA: "body",
    DocItemLabel.CODE: "body",
    DocItemLabel.REFERENCE: "body",
    DocItemLabel.CAPTION: "caption",
    DocItemLabel.PAGE_HEADER: "header",
    DocItemLabel.PAGE_FOOTER: "footer",
    DocItemLabel.TABLE: "table",
    DocItemLabel.PICTURE: "figure",
    DocItemLabel.CHART: "figure",
}


def logs_to_stderr() -> None:
    """Docling warnings must not precede the JSON on stdout."""
    root = logging.getLogger()
    if not root.handlers:
        logging.basicConfig(stream=sys.stderr, level=logging.WARNING)
    for handler in root.handlers:
        stream = getattr(handler, "stream", None)
        if stream is sys.stdout:
            handler.setStream(sys.stderr)


def main() -> None:
    logs_to_stderr()
    parser = argparse.ArgumentParser()
    parser.add_argument("pdf")
    parser.add_argument("--figures", required=True)
    args = parser.parse_args()
    pdf_path = Path(args.pdf)
    figure_dir = Path(args.figures)
    figure_dir.mkdir(parents=True, exist_ok=True)

    options = PdfPipelineOptions()
    options.do_ocr = False
    options.do_table_structure = True
    options.do_picture_description = False
    options.do_picture_classification = False
    options.do_chart_extraction = False
    options.do_formula_enrichment = False
    options.do_code_enrichment = False
    options.generate_picture_images = True
    options.force_backend_text = True
    options.enable_remote_services = False
    converter = DocumentConverter(
        format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)}
    )
    result = converter.convert(str(pdf_path))
    logs_to_stderr()
    document = result.document
    regions: list[dict] = []
    title: str | None = None
    figure_counts: dict[int, int] = {}

    for item, _level in document.iterate_items():
        kind = KIND.get(item.label)
        if kind is None:
            continue
        page = page_number(item)
        if kind == "figure":
            figure_counts[page] = figure_counts.get(page, 0) + 1
            index = figure_counts[page]
            saved = save_picture(item, document, figure_dir, page, index)
            regions.append(
                {
                    "kind": "figure",
                    "page": page,
                    "text": "",
                    "image": f"figures/p{page}-{index}.png" if saved else None,
                }
            )
            continue
        if kind == "table":
            rows = table_rows(item)
            if rows:
                regions.append({"kind": "table", "page": page, "text": "", "rows": rows})
            continue
        text = " ".join(str(getattr(item, "text", "") or "").split())
        if kind == "title" and text and title is None:
            title = text
        if not text:
            continue
        regions.append({"kind": kind, "page": page, "text": text})

    version = "2.159.2"
    try:
        import docling

        version = str(getattr(docling, "__version__", version))
    except ImportError:
        pass
    json.dump(
        {"tool": "docling", "version": version, "title": title, "regions": regions},
        sys.stdout,
        ensure_ascii=False,
    )
    sys.stdout.write("\n")


def page_number(item: object) -> int:
    prov = getattr(item, "prov", None) or []
    if not prov:
        return 1
    number = getattr(prov[0], "page_no", None)
    try:
        return max(1, int(number))
    except (TypeError, ValueError):
        return 1


def table_rows(item: TableItem) -> list[list[str]]:
    data = getattr(item, "data", None)
    grid = getattr(data, "grid", None) if data is not None else None
    rows: list[list[str]] = []
    if grid:
        for row in grid:
            cells = [" ".join(str(getattr(cell, "text", "") or "").split()) for cell in row]
            if any(cells):
                rows.append(cells)
    return rows


def save_picture(item: PictureItem, document: object, figure_dir: Path, page: int, index: int) -> bool:
    image = item.get_image(document)
    target = figure_dir / f"p{page}-{index}.png"
    if image is not None:
        image.save(target, format="PNG")
        return target.is_file() and target.stat().st_size > 8
    # Crop the page with PyMuPDF when Docling did not rasterize the picture.
    prov = getattr(item, "prov", None) or []
    bbox = getattr(prov[0], "bbox", None) if prov else None
    if bbox is None:
        return False
    pdf = pymupdf.open(document.origin.filename) if getattr(getattr(document, "origin", None), "filename", None) else None
    if pdf is None:
        return False
    try:
        page_obj = pdf[page - 1]
        rect = pymupdf.Rect(float(bbox.l), float(bbox.t), float(bbox.r), float(bbox.b))
        # Docling bboxes are bottom-left. PyMuPDF is top-left.
        height = page_obj.rect.height
        clip = pymupdf.Rect(rect.x0, height - rect.y1, rect.x1, height - rect.y0) & page_obj.rect
        if clip.is_empty or clip.width < 2 or clip.height < 2:
            return False
        pixmap = page_obj.get_pixmap(clip=clip, dpi=120, colorspace=pymupdf.csRGB, alpha=False)
        pixmap.save(target)
        return target.is_file() and target.stat().st_size > 8
    finally:
        pdf.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"layout_docling: {error}", file=sys.stderr)
        sys.exit(1)
