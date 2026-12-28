# Architecture

Hypothesis is a local endocrinology library. Published PDFs become markdown that keeps the publisher’s text. Personal notes, quotes, and documents sit beside those studies. People use the Next app. Agents use the app’s read-only MCP service or a native qmd installation.

The app process and the command-line tool call the same handlers. Nothing in the library is rewritten by a model unless `hypothesis repair` transcribes a scan that already failed extraction.

## Desktop bundles

The Electron main process opens a sandboxed window and starts a child using Electron’s Node runtime. The child serves the Next production build on a dynamic loopback port. Only the local window receives the session header needed for access. The main process blocks external navigation. Closing the last window stops the child. The desktop app never publishes a service to the network.

The same child serves authenticated, read-only MCP at `http://127.0.0.1:8787/mcp`. The Agents menu copies the endpoint or token. A busy port disables MCP while the library remains usable. Both the UI and MCP call the PDF and search handlers through their respective contracts. Only the UI can mutate library data.

`HYPOTHESIS_ROOT` points to the user’s home folder plus `Hypothesis Library`. The desktop inbox is its `Papers/` directory. Markdown, MDX, figures, project JSON and the import manifest remain ordinary files outside the application. `HYPOTHESIS_STATE_DIR` points to the Electron profile’s `services/` directory. It holds the private token, qmd configuration, SQLite index and index status. Desktop qmd runs with the packaged Node runtime and native SQLite modules. The CLI paths below apply to a source checkout.

## Native processes

`hypothesis serve` starts three listeners on `127.0.0.1`:

| Port | Process | Role |
|------|---------|------|
| 3310 | `src/prefix-proxy.ts` | Public local entry. Tailscale Serve forwards `/hypothesis` here. |
| 3311 | Next (`next start`, or `next dev` with `--dev`) | Pages and the HTTP API. |
| 8787 | `src/mcp.ts` | JSON-RPC MCP. POST only. Bearer token in `library/mcp-token`. |

`HYPOTHESIS_PROXY_PORT`, `HYPOTHESIS_NEXT_PORT`, `HYPOTHESIS_MCP_PORT`, and `HYPOTHESIS_BASE_PATH` override the defaults. The base path is `/hypothesis`.

Tailscale Serve strips `/hypothesis` before the request reaches the machine. Next is built with `basePath=/hypothesis`, so the proxy puts the prefix back and drops a trailing slash. A request whose path is already `/mcp` goes to the MCP port with the prefix left off. `hypothesis serve --publish` requests `tailscale serve` and the Works catalog update.

Next is production mode after `npm run build`. The build sets `HYPOTHESIS_SKIP_INDEX=1` so compiling pages does not rebuild the qmd index.

## One contract, three doors

`src/contract.ts` is a never-rest `ContractDef`. `src/handlers.ts` composes the PDF and qmd services from `src/services/` with graph, project and note handlers. `src/client.ts` exposes three doors over those handlers:

| Door | Contract | Who calls it |
|------|----------|----------------|
| `hypothesisClient` | Full | The CLI and the React pages, in process. |
| `hypothesisApi` | Full | `app/api/[...path]/route.ts`, after stripping `/hypothesis` and `/api`. |
| `hypothesisReadDispatcher` | `readContract` | The MCP server. |

`readContract` is status, search, graph, projects, project, and reference. Ingest, repair, reindex, creating a project or note, and saving a hit or quote stay on this machine. The MCP server checks the bearer with a constant-time compare and answers `initialize`, `tools/list`, `ping`, and `tools/call`.

CLI commands are `ingest`, `index`, `search`, `repair`, `status`, `watch`, and `serve`. `bin/hypothesis` activates mise, then runs `src/cli.ts`.

## Disk

`HYPOTHESIS_ROOT` is the repository unless the environment overrides it.

```
content/references/<id>.md          assembled study
content/references/<id>/figures/    page images the layout tool kept
content/handbook/*.mdx              this handbook
content/notes/<id>.md               notebook page with optional exact quotes
content/todos/<id>.md               local Markdown checkbox and links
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

JSON writes go to a temp file in the same directory, then rename. There is no delete API. Removing a study means editing `library/manifest.json` and `library/receipts.json`, deleting the PDF markdown and figures, then running `hypothesis index`.

## Import

`ingestPath` walks a PDF or a folder. Each file goes through `importPdf`.

1. Poppler must answer. `pdftotext` and `pdfinfo` are required. A missing tool returns an error receipt and writes nothing.
2. The PDF bytes are hashed. Matching bytes, layout method and assembly revision leave the markdown untouched and record `unchanged`.
3. `pdfinfo` and `pdftotext -bbox-layout` run. The word boxes are the text layer.
4. The clinical gate (`hypothesis-clinical-1` in `src/core/gate.ts`) reads the title and text. An NHS number, hospital number, medical-record number, SSN, a clinic-letter heading, or a date of birth sitting next to a patient identifier is `refused`. The PDF is not copied into `content/` and is not indexed. The receipt withholds the source path, slug and title.
5. A thin or empty text layer, or an encrypted file with no text, is a `scan`. It is stored in `failures.json` and is not indexed.
6. A study is laid out by PyMuPDF (`tools/layout_pymupdf.py` via `tools/.venv`, or `HYPOTHESIS_LAYOUT_PYTHON`). The method string is `pymupdf-layout`. `tools/layout_docling.py` is the unused alternate. The layout process runs with the hub offline, and `XAI_API_KEY` is removed from its environment.
7. `retainTextLayer` drops any layout fragment whose words are not in that page’s Poppler text. Dropped fragments are counted on the receipt. They are not sent to a model.
8. `studyDocument` writes the markdown. The body is a provenance line plus `## Page N` sections. Frontmatter records the PDF path, both hashes, the Poppler version, the method, a version history, and links. DOIs and `[[wiki]]` targets are extracted. Links a person marked `origin: manual` are kept across re-imports. The version number increments when the file is rewritten.
9. Figure files named `p<page>-<n>.png` are copied next to the study. The app serves them from `app/figures/[...parts]`. The PDF itself is served from `app/pdfs/[...id]`.

A write triggers `reindex`. A run that only records refusals or unchanged files still rebuilds `library/graph.json`.

## Search index

In a source checkout, qmd is a separate binary (`~/.local/bin/qmd`, or `qmd` on `PATH`). It is not an npm dependency. The index name is `hypothesis`. Four collections cover references, handbook, notes, and projects, each with mask `**/*.{md,mdx}` so the handbook is included.

`ensureIndex` runs on status and search. It hashes the relative path, size, and mtime of every `.md`, `.mdx`, and `.json` file under those four trees. A matching fingerprint skips the update. `hypothesis index` forces one. One reindex runs at a time.

Home-page search and Cmd-K both call `GET /api/search`, which shells out to `qmd --index hypothesis search`. The handbook’s own finder is Fumadocs fuzzy search on Shift-Cmd-K (`app/api/docs-search`), and it does not use qmd.

## Notebook, to-dos and project drafts

A project is a folder. `project.mdx` is the document. `quotes.json` holds saved hits and quotes. A quote is stored only when `selectorAround` finds the exact characters on that page. The record keeps the page, a short prefix and suffix, the PDF sha256, and the markdown content sha256. The document cites with `<Cite id="q_..." />`. The appendix is derived from the hits and quotes when the project is read. It is not a second file.

Tiptap edits a Markdown page under `content/notes`. Frontmatter stores timestamps, word count and linked items. The details panel reads linked tasks separately so completion stays current. Each saved passage in its YAML records the paper ID, title, PDF hash, page, starting offset and verbatim text. Adding a passage checks its exact position in the page text. The reader checks the position and PDF hash again before marking the words. Editing a note checks its file revision and keeps the quotes. Creating or updating a note, project or study triggers indexing.

The @ picker searches titles, quoted passages and DOI citations locally. It saves regular Markdown links. A to-do is a Markdown checkbox under `content/todos`. The app reads open tasks back from disk to show them beside the linked notes and papers. To-dos are outside the four qmd collections and the MCP contract.

## Graph

`buildGraph` writes `library/graph.json`. Study nodes come from the manifest. Edges come from frontmatter links: a DOI becomes a citation node, anything else points at the recorded target, and `origin` is `extracted` or `manual`. A note links to the papers it quotes and the items it mentions. Each project node links to a study with `quote` when a quote exists and `consulted` when a hit exists without a quote.

## Weekly search

The Searches page edits `watch/registry.json`. `hypothesis watch` reads that file and runs each enabled search, one after another, in this process. The schedule in that file is Sunday 21:00 Pacific/Auckland unless it is edited. `hypothesis watch install` writes the user timer `hypothesis-watch.timer` from the schedule and enables it. A search can change without reinstalling. A new weekday or time needs install again.

A finished run is a folder `ingestion/<UTC stamp>/`. `ingestion/latest.json` names that folder only after `run.json` is written. Each search has `<stamp>/<id>/items.json` with `id`, `title`, `url`, `publishedAt`, and `summary`. A search that fails is recorded there and the remaining searches still run. These files are a source another reader can pick up. They are not studies. `hypothesis ingest` is still the import.

A feed search fetches its URL with GET. A redirect is followed only when the next host is on that search’s `allow` list. Items with no date, items older than `withinDays`, and items whose titles miss `titleIncludes` are counted and not staged. A PubMed search calls `eutils.ncbi.nlm.nih.gov` only, limited by `reldate` and `retmax`.

The timer runs while this login session exists. `Persistent=true` runs a missed Sunday once the session is back.

## Repair

`hypothesis repair` reads scan and encrypted rows in `failures.json`. Extractor failures are left for a person. With `XAI_API_KEY` set, the first eight pages are rendered with `pdftoppm` and sent to `grok-4.7`. A matching hash is required before transcription. Only a transcription that passes the gate is cached under `library/llm-cache` by PDF hash. The same clinical gate runs on the transcription. A pass is written with method `transcription` and is labeled as not the publisher’s text. A refusal or a still-thin result is not indexed.

## Pages

The main views are Library (`/`), Notebook (`/notes`) and To-dos (`/todos`). The Fumadocs notebook builds its sidebar and search from personal Markdown on disk. The app renders note text without running MDX. Help uses the bundled Fumadocs MDX from `content/handbook`. Menu also opens the citation graph, project drafts, import history and agent setup.

## What stays outside the repo

Node 22 comes from `mise.toml`. npm installs the app. Poppler supplies `pdftotext`, `pdfinfo`, and `pdftoppm`. The layout venv supplies PyMuPDF. qmd supplies the bot index. Tailscale Serve and the Works catalog publish the bookmark. Publishing is opt-in.
