# Layout assembly report

28 December 2026. Written when the Docling corpus run was stopped on request. The live Lewis library was not changed.

## Result

PyMuPDF is ahead of Docling on the papers that finished. Neither tool passes every agreed row. The library on disk is still the old `pdftotext-pages` text, version 1, last indexed `2026-12-27T10:25:56.649Z`. Nine studies, no failures. `lewis.service` was not restarted.

SciELO was the paper still running. It was stopped during model load, so Docling has no score for that file. The other eight Docling conversions had already finished and were scored.

## Scores

A row passes only when the check is true. Row 4 is SciELO. Docling never produced that file. Rows 13–15 are unit tests of the import gate and version rules, not of a layout engine. Those tests passed (25 tests across layout, import, pdfbin, gate, and bbox).

| Row | Check | PyMuPDF | Docling |
|---|---|---|---|
| 1 | ATA 2004 page 3, the hyperthyroidism sentence is intact | pass | pass |
| 2 | ATA 2004, `0.51%` and `2.18%` are table cells | pass | pass |
| 3 | ATA 2013, “Jerome M. Hershman” is outside the body | fail | fail |
| 4 | SciELO, `literature` is one word and the hospital is not inside it | pass | not run |
| 5 | PLOS, `incidence of TAO` is clear of the copyright line | pass | pass |
| 6 | PLOS introduction sentence is unchanged | pass | pass |
| 7 | Frontiers page 2, the asymmetric-GO sentence is unchanged | pass | fail |
| 8 | MDPI Figure 1 caption, and `figures/p2-1.png` is a real PNG | pass | pass |
| 9 | IFAC, `Abstract:` and `medication` are not on the same line | fail | fail |
| 10 | HPT title is the paper title, not `Subject:` | pass | pass |
| 11 | The PLOS sentence is an exact quote; a one-character change misses | pass | pass |
| 12 | Every scored fragment is in that page’s Poppler word bag | pass | fail, 13 fragments |

PyMuPDF was scored on all nine PDFs (175 pages). Docling was scored on eight (141 pages).

Saved boards:

- `/home/dan/.cache/lewis-layout-score/pymupdf-score.txt`
- `/home/dan/.cache/lewis-layout-score/docling-score.txt`

The JSON and figure crops were copied off `/tmp` to `/home/dan/.cache/lewis-layout-score/pymupdf` and `.../docling`. `/tmp` is wiped on reboot.

## The two misses both tools share

**Row 3.** ATA 2013 page 2 contains “Jerome M. Hershman” twice: once in the masthead, and once as the commentary byline. The byline is part of the article. Parking every right-hand column, or special-casing the name, would also hide real text on other papers (the IFAC body is a right-hand column). Leave this as a recorded miss.

**Row 9.** The IFAC abstract is one sentence that starts with `Abstract:` and later says `medication`. Wrapped lines are joined with spaces so a quote can be one contiguous string. That join puts both words on the same Markdown line, so the literal check fails. The old scrambled order (`Abstract: medication Model-based`) is gone. Keeping the visual line breaks would pass row 9 and fail the contiguous sentences in rows 1, 5, and 7. Space-joining stays. Leave row 9 as a recorded miss.

## Where Docling falls behind

**Row 7 is a page miss, not a rewrite.** Poppler puts `we review the available literature on asymmetric GO` on page 2 of the Frontiers PDF. PyMuPDF copies it onto page 2. Docling copies the same words onto page 1. Quotes open on `## Page N`, so the page number matters. A faster CPU will not move that region; it is already in the saved JSON.

**Row 12 is token fidelity.** Docling’s strings are not always the Poppler tokens from that page. Examples from the 13 misses:

- Glued ranges and citations: `1993-1997`, `2013;25:122-124`, `29-31`, `9-34%`, `therapy.[3-6]`, `L-T4`.
- Extra words on Frontiers page 2, including `standardized` and `CAS`.
- A PLOS page 2 methods paragraph that contains `questionnaire`, `interviewed`, and `ophthalmologist`, none of which are in that page’s Poppler word bag.

PyMuPDF passes row 12 because it copies Poppler words into the layout boxes instead of trusting the layout tool’s own text. Docling was run with OCR off and `force_backend_text` on. It still normalizes.

Docling’s `title` field was null on every paper. The title rule still recovered the HPT title from the title region and pdfinfo, so row 10 passed.

ATA 2013 logged one table warning: a predicted 9×2 grid hit Docling’s 1024-step decode limit and was kept as a single cell (table 39, page 1). The file still wrote. That page is not one of the table checks. The table check that exists (ATA 2004, row 2) passed.

## Time on this ThinkPad

Intel i7-2620M, about 7.6 GiB RAM. One Docling process, about three cores and 2 GB.

| Paper | Pages | Docling |
|---|---|---|
| IFAC | 8 | about 38 min, including the first model load |
| HP curves | 18 | 1 h 14 min |
| HPT setpoint | 15 | 57 min |
| ATA 2004 | 24 | 1 h 42 min |
| ATA 2013 | 23 | 1 h 27 min |
| Frontiers | 5 | 19 min |
| MDPI | 32 | 2 h 10 min |
| PLOS | 16 | 1 h 5 min |
| SciELO | 34 | stopped |

That is about 4 minutes a page. The nine PyMuPDF JSON files were written between 00:08 and 00:10, so that corpus was minutes.

The overnight queue was cut once by the 10-hour job limit, during SciELO, after the other papers had finished. SciELO was started again and then stopped on request a few minutes into model load. Nothing of that second run was kept.

## What is already built

- `src/core/layout.ts` turns regions into Markdown: left column before right, GFM tables, `###` headings only when the layout tool labels them, figures as `![](figures/pN-n.png)` plus the printed caption, furniture after `<!-- furniture -->`.
- `tools/layout_pymupdf.py` uses PyMuPDF 2.3 boxes and Poppler word boxes. No OCR. No network.
- `tools/layout_docling.py` uses Docling 2.159.2, standard pipeline, TableFormer on, OCR off, picture description and chart VLM off. `tools/.venv` holds both tools and is about 6.7 GB. It is gitignored.
- `tools/score-corpus.ts` scores a JSON directory against `examples/pdfs`. The oracle is `pdftotext -bbox-layout` words, not `-layout` (column interleave false-fails a real hyphen join).
- `src/core/import.ts` can call a layout tool. The gate runs on Poppler words before that call. A refused clinic letter writes nothing. A `pdftotext-pages` study is reassembled once, version 2, and keeps manual links. A second import of the same bytes and the same method does not bump the version. A layout failure writes nothing.
- `LAYOUT_TOOL` in `src/core/pdfbin.ts` is `'pymupdf'`. `runLayout` deletes `XAI_API_KEY` and sets the Hugging Face offline flags. Its timeout is 600 seconds, which is too short for Docling on this machine. The overnight script called Python directly, so it was not under that cap.
- Figure routes and the study view can render the new Markdown. The running server is still the previous build.
- The gap assembler in `src/core/bbox.ts` is still unit-tested and is no longer what ingest uses.
- No model was called. Repair is still the only model path, and only for a scan.

PyMuPDF is AGPL-3.0 or a paid Artifex license. It stays a subprocess. It is not vendored into the Next bundle.

## What the next machine should do

Speed fixes the wait. It does not fix the Docling page miss or the token misses. Those are in the finished JSON.

1. Treat PyMuPDF as the layout engine. Docling lost rows 7 and 12, which PyMuPDF passed. That is the agreed reason to keep PyMuPDF.
2. Keep rows 3 and 9 as recorded misses. Do not special-case Hershman. Do not hand-patch the IFAC page.
3. Re-ingest `examples/pdfs/` with `pymupdf-layout`. Expect version 2, the HPT title as the paper title, manual links kept, and an empty failure list.
4. Stop `lewis.service`, build with `LEWIS_SKIP_INDEX=1`, start the unit. The public path stays `/lewis` on the tailnet. No Funnel.
5. Optional: run Docling on SciELO only, to fill in row 4. It will not overturn rows 7 and 12.

Do not turn on a VLM or OCR-everything to clean the misses. Do not add GROBID unless chopped DOIs show up after this ingest. Do not build embeddings in this step. Do not put patient records in the corpus.

Re-score from the saved JSON, without another conversion:

```bash
cd /home/dan/Work/lewis
eval "$(mise activate bash)"
npx tsx tools/score-corpus.ts /home/dan/.cache/lewis-layout-score/pymupdf examples/pdfs
npx tsx tools/score-corpus.ts /home/dan/.cache/lewis-layout-score/docling examples/pdfs
```

The Docling command exits 1 because rows fail. That is the score, not a crash.
