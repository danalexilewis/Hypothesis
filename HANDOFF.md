# Handoff

Continue this on the faster machine. The GitHub repo is `git@github.com:danalexilewis/Hypothesis.git`. The app is still called Lewis: paths, the systemd unit, and the tailnet route `/lewis` use that name. Hypothesis is the repository name.

Read this file, then [docs/layout-assembly-report.md](docs/layout-assembly-report.md). [ARCHITECTURE.md](ARCHITECTURE.md) is the process map. [AGENTS.md](AGENTS.md) and [RULES.md](RULES.md) are the constraints.

## Decision already made

PyMuPDF is the layout engine. Docling lost two rows that PyMuPDF passed, on papers that had already finished. A faster CPU does not fix those rows. They are written up in the layout report.

Both tools miss the same two checks. Leave them recorded:

- ATA 2013: “Jerome M. Hershman” stays in the body, because the byline is part of the article. Do not special-case the name.
- IFAC: `Abstract:` and `medication` share a line because wrapped lines are joined into a quotable sentence. Do not hand-patch that page.

Do not resume the Docling queue. Do not call a model to clean a page that already has a text layer. Do not turn on a VLM or OCR-everything. Do not add GROBID unless a chopped DOI shows up after the new ingest. Do not build embeddings in this step.

## What is not in git

These stay on the ThinkPad, or are rebuilt on the new machine:

- `library/` holds the manifest, the qmd fingerprint, and `library/mcp-token`. The token is a secret. It is gitignored.
- `content/references/`, `content/notes/`, and `content/projects/` are gitignored. The nine live studies are still `pdftotext-pages`, version 1, last indexed `2026-12-27T10:25:56.649Z`.
- `tools/.venv` is about 6.7 GB and is gitignored. Rebuild it. PyMuPDF is the package you need. Docling is optional and only fills the unscored SciELO row.
- The score JSON and figure crops are on the ThinkPad at `~/.cache/lewis-layout-score/`. `/tmp/layout-docling` and `/tmp/layout-pymupdf` disappear on reboot. The report has the pass/fail table, so the next machine does not need those files to ingest.

The nine example PDFs are in `examples/pdfs/` (175 pages). They are public papers. Do not add patient records, clinic letters, the 1836 Cooper scan, or the 1929 Eberts book.

## Next steps

1. Install Node 22 with mise (`mise.toml` pins `node = "22"`), Poppler (`pdftotext`, `pdfinfo`, `pdftoppm`), and qmd. System Node on the ThinkPad had no npm. Use mise.
2. `npm install` and `npm test` from the repo root.
3. Create the layout venv and install PyMuPDF only:

   ```sh
   python3 -m venv tools/.venv
   tools/.venv/bin/pip install pymupdf
   ```

   Put the venv on `/home`, not on a small `/tmp`. Docling plus torch filled a 4 GB tmpfs.
4. Ingest the examples. The gate runs before any library write. A clinic letter writes nothing. Each previous `pdftotext-pages` study becomes version 2 once, and manual links are kept. A second import of the same bytes and method `pymupdf-layout` does not bump the version.

   ```sh
   bin/lewis ingest examples/pdfs
   ```

   `LAYOUT_TOOL` in `src/core/pdfbin.ts` is already `pymupdf`. `runLayout` drops `XAI_API_KEY` from the child. Its timeout is 600 seconds, which is enough for PyMuPDF and too short for Docling.
5. Expect nine studies, an empty failure list, and the HPT paper titled “Data-based Model Identification of the Hypothalamus-Pituitary-Thyroid Complex”, not `Subject:`. Search still hits “desiccated thyroid” and “Latin American Thyroid”.
6. Stop the service, build, and start it again. `next start` does not see source edits until that rebuild.

   ```sh
   # from the repo, with mise active
   LEWIS_SKIP_INDEX=1 npm run build
   systemctl --user restart lewis.service
   ```

7. Serve on the tailnet at `/lewis` only. No Funnel. No second password. The app binds `127.0.0.1`. The new machine has its own MagicDNS name. The ThinkPad bookmark is `https://dan-lenovo-thinkpadx220.taild93340.ts.net/lewis`.

## Service

The ThinkPad unit is a user service. Recreate it with this machine’s paths. Do not copy its `PATH`, which pins one mise Node install.

```
WorkingDirectory=<repo>
Environment=LEWIS_ROOT=<repo>
Environment=LEWIS_BASE_PATH=/lewis
ExecStart=<repo>/bin/lewis serve
Restart=on-failure
```

`bin/lewis serve --no-publish` skips Tailscale and the Works catalog. `--dev` uses the Next dev server.

Ports on the ThinkPad: prefix proxy `127.0.0.1:3310`, Next `127.0.0.1:3311`, MCP `127.0.0.1:8787`. Next `basePath` is `/lewis`. The proxy file is `src/prefix-proxy.ts`. A file named `src/proxy.ts` is claimed by Next.

## Checks that already pass

`npm test` on the ThinkPad: 25 tests in layout, import, pdfbin, gate, and bbox. The gate allows “patients with Graves” and refuses a clinic letter. Quotes fail closed: `locateQuote` is an exact string match.

PyMuPDF is AGPL-3.0, or a paid Artifex license. Call it as a subprocess. Do not vendor it into the Next bundle.

## Score again

Only if you want to re-read the saved boards on the ThinkPad:

```sh
npx tsx tools/score-corpus.ts ~/.cache/lewis-layout-score/pymupdf examples/pdfs
npx tsx tools/score-corpus.ts ~/.cache/lewis-layout-score/docling examples/pdfs
```

The Docling command exits 1 because rows fail. That is the score. SciELO is absent from the Docling directory, so row 4 was not run for Docling. Running it later does not change the choice of engine.
