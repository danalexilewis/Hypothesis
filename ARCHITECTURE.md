# Architecture

Lewis is a local endocrinology library. Published PDFs become markdown that keeps the publisher’s text. David’s notes, quotes, and documents sit beside those studies. People use the Next app. Agents use qmd on this machine, or the read-only MCP server on the tailnet.

The app process and the command-line tool call the same handlers. Nothing in the library is rewritten by a model unless `lewis repair` transcribes a scan that already failed extraction.

## Processes

`lewis serve` starts three listeners on `127.0.0.1`:

| Port | Process | Role |
|------|---------|------|
| 3310 | `src/prefix-proxy.ts` | Public local entry. Tailscale Serve forwards `/lewis` here. |
| 3311 | Next (`next start`, or `next dev` with `--dev`) | Pages and the HTTP API. |
| 8787 | `src/mcp.ts` | JSON-RPC MCP. POST only. Bearer token in `library/mcp-token`. |

`LEWIS_PROXY_PORT`, `LEWIS_NEXT_PORT`, `LEWIS_MCP_PORT`, and `LEWIS_BASE_PATH` override the defaults. The base path is `/lewis`.

Tailscale Serve strips `/lewis` before the request reaches the machine. Next is built with `basePath=/lewis`, so the proxy puts the prefix back and drops a trailing slash. A request whose path is already `/mcp` goes to the MCP port with the prefix left off. `lewis serve --no-publish` skips `tailscale serve` and the Works catalog update.

Next is production mode after `npm run build`. The build sets `LEWIS_SKIP_INDEX=1` so compiling pages does not rebuild the qmd index.

## One contract, three doors

`src/contract.ts` is a never-rest `ContractDef`. `src/handlers.ts` implements it. `src/client.ts` exposes three doors over those handlers:

| Door | Contract | Who calls it |
|------|----------|----------------|
| `lewisClient` | Full | The CLI and the React pages, in process. |
| `lewisApi` | Full | `app/api/[...path]/route.ts`, after stripping `/lewis` and `/api`. |
| `lewisReadDispatcher` | `readContract` | The MCP server. |

`readContract` is status, search, graph, projects, project, and reference. Ingest, repair, reindex, creating a project or note, and saving a hit or quote stay on this machine. The MCP server checks the bearer with a constant-time compare and answers `initialize`, `tools/list`, `ping`, and `tools/call`.

CLI commands are `ingest`, `index`, `search`, `repair`, `status`, and `serve`. `bin/lewis` activates mise, then runs `src/cli.ts`.

## Disk

`LEWIS_ROOT` is the repository unless the environment overrides it.

```
content/references/<id>.md          assembled study
content/references/<id>/figures/    page images the layout tool kept
content/handbook/*.mdx              this handbook
content/notes/<id>.md
content/projects/<slug>/project.mdx
content/projects/<slug>/quotes.json
library/manifest.json               id → pdf path, sha256, method, version
library/failures.json               scans and extractor failures
library/receipts.json               every import decision
library/index-status.json           last qmd update and content fingerprint
library/graph.json                  studies, citations, projects
library/mcp-token                   mode 0600
library/llm-cache/<sha256>.md       repair transcription cache
examples/pdfs/                      corpus used to exercise ingest
```

JSON writes go to a temp file in the same directory, then rename. There is no delete API. Removing a study means editing `library/manifest.json` and `library/receipts.json`, deleting the PDF markdown and figures, then running `lewis index`.

## Import

`ingestPath` walks a PDF or a folder. Each file goes through `importPdf`.

1. Poppler must answer. `pdftotext` and `pdfinfo` are required. A missing tool returns an error receipt and writes nothing.
2. The PDF bytes are hashed. The same bytes and the same layout method leave the markdown untouched and record `unchanged`.
3. `pdfinfo` and `pdftotext -bbox-layout` run. The word boxes are the text layer.
4. The clinical gate (`lewis-clinical-1` in `src/core/gate.ts`) reads that text. An NHS number, hospital number, medical-record number, SSN, a clinic-letter heading, or a date of birth sitting next to a patient identifier is `refused`. The PDF is not copied into `content/` and is not indexed. The receipt is the record.
5. A thin or empty text layer, or an encrypted file with no text, is a `scan`. It is stored in `failures.json` and is not indexed.
6. A study is laid out by PyMuPDF (`tools/layout_pymupdf.py` via `tools/.venv`, or `LEWIS_LAYOUT_PYTHON`). The method string is `pymupdf-layout`. `tools/layout_docling.py` is the unused alternate. The layout process runs with the hub offline, and `XAI_API_KEY` is removed from its environment.
7. `retainTextLayer` drops any layout fragment whose words are not in that page’s Poppler text. Dropped fragments are counted on the receipt. They are not sent to a model.
8. `studyDocument` writes the markdown. The body is a provenance line plus `## Page N` sections. Frontmatter records the PDF path, both hashes, the Poppler version, the method, a version history, and links. DOIs and `[[wiki]]` targets are extracted. Links a person marked `origin: manual` are kept across re-imports. The version number increments when the file is rewritten.
9. Figure files named `p<page>-<n>.png` are copied next to the study. The app serves them from `app/figures/[id]/[file]`. The PDF itself is served from `app/pdfs/[...id]`.

A write triggers `reindex`. A run that only records refusals or unchanged files still rebuilds `library/graph.json`.

## Search index

qmd is a separate binary (`~/.local/bin/qmd`, or `qmd` on `PATH`). It is not an npm dependency. The index name is `lewis`. Four collections cover references, handbook, notes, and projects, each with mask `**/*.{md,mdx}` so the handbook is included.

`ensureIndex` runs on status and search. It hashes the relative path, size, and mtime of every `.md`, `.mdx`, and `.json` file under those four trees. A matching fingerprint skips the update. `lewis index` forces one. One reindex runs at a time.

Home-page search and Cmd-K both call `GET /api/search`, which shells out to `qmd --index lewis search`. The handbook’s own finder is Fumadocs fuzzy search on Shift-Cmd-K (`app/api/docs-search`), and it does not use qmd.

## Projects, notes, quotes

A project is a folder. `project.mdx` is the document. `quotes.json` holds saved hits and quotes. A quote is stored only when `selectorAround` finds the exact characters on that page. The record keeps the page, a short prefix and suffix, the PDF sha256, and the markdown content sha256. The document cites with `<Cite id="q_..." />`. The appendix is derived from the hits and quotes when the project is read. It is not a second file.

A note is one markdown file under `content/notes`. Creating a project, a note, or a study reindexes.

## Graph

`buildGraph` writes `library/graph.json`. Study nodes come from the manifest. Edges come from frontmatter links: a DOI becomes a citation node, anything else points at the recorded target, and `origin` is `extracted` or `manual`. Each project node links to a study with `quote` when a quote exists and `consulted` when a hit exists without a quote.

## Repair

`lewis repair` reads scan and encrypted rows in `failures.json`. Extractor failures are left for a person. With `XAI_API_KEY` set, the first eight pages are rendered with `pdftoppm` and sent to `grok-4.7`. The transcription is cached under `library/llm-cache` by PDF hash. The same clinical gate runs on the transcription. A pass is written with method `transcription` and is labeled as not the publisher’s text. A refusal or a still-thin result is not indexed.

## Pages

The shell links Search (`/`), Handbook, References, Projects, Notes, Graph, and Import. Handbook pages are Fumadocs MDX from `content/handbook`, loaded in `lib/source.ts`. Study pages render the assembled markdown and can save a selection into the open project.

## What stays outside the repo

Node 22 comes from `mise.toml`. npm installs the app. Poppler supplies `pdftotext`, `pdfinfo`, and `pdftoppm`. The layout venv supplies PyMuPDF. qmd supplies the bot index. Tailscale Serve and the Works catalog publish the bookmark. The user unit `lewis.service` runs `bin/lewis serve`.
