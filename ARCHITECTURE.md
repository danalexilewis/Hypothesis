# Architecture

Hypothesis is a local endocrinology library. Published PDFs become markdown that keeps the publisher’s text. Personal notes, quotes, and documents sit beside those studies. People use the Next app. Agents use the app’s local MCP service or a native qmd installation.

The app process and the command-line tool call the same handlers. Nothing in the library is rewritten by a model unless `hypothesis repair` transcribes a scan that already failed extraction.

## Desktop bundles

The Electron main process opens a sandboxed window and starts a child using Electron’s Node runtime. The child serves the Next production build on a dynamic loopback port. Only the local window receives the session header needed for access. The main process blocks external navigation. Closing the last window stops the child. The desktop app stays off the network unless the person turns on [device access](#device-access).

The same child serves authenticated MCP at `http://127.0.0.1:8787/mcp`. The Agents menu copies the endpoint or token. A busy port disables MCP while the library remains usable. Both the UI and MCP call the PDF and search handlers through their respective contracts. Only the UI can mutate library data. An agent can add abstracts to the review queue; see [Agent access](#agent-access).

For development, `npm run dev` opens the same Electron shell with a separate Node child running Next in development mode. Its library and profile are isolated under `library/desktop-dev/` by default; `HYPOTHESIS_DEV_HOME` overrides that home. The child applies the same loopback session-header boundary and is stopped with the window. `npm run dev:web` keeps the original source-checkout browser workflow. Hypothesis runs independently of Strata.

`HYPOTHESIS_ROOT` points to the user’s home folder plus `Hypothesis Library`. The desktop inbox is its `Papers/` directory. Markdown, MDX, figures, project JSON and the import manifest remain ordinary files outside the application. `HYPOTHESIS_STATE_DIR` points to the Electron profile’s `services/` directory. It holds the private token, qmd configuration, SQLite index and index status. Desktop qmd runs with the packaged Node runtime and native SQLite modules. The CLI paths below apply to a source checkout.

## Device access

**Sharing → Your other devices** lets a person open their library from a phone or laptop through Tailscale Serve. It is off by default. `tools/desktop/devices.cjs` holds the listener, the access rules and the Tailscale commands.

When it is on, the backend child listens on `127.0.0.1:3312` and runs `tailscale serve --bg --yes --https=443 --set-path=/hypothesis http://127.0.0.1:3312/hypothesis`. Turning it off closes the listener first, then removes that path from Serve. The choice is saved in `devices.json` in the state directory. At the next start the app turns access on again and retries each minute until Tailscale is connected.

There is no Hypothesis login. Each request must name this computer's tailnet host and carry a `Tailscale-User-Login` header equal to the login that owns this computer. Serve sets that header and removes any copy a caller sends. Public Funnel traffic and tagged devices have no such header, and people given access to the computer have a different login. Other programs on this computer can forge the header, as they can already read the library files.

| Request | Allowed from another device |
|---------|-----------------------------|
| Pages, figures, PDFs and source files | Yes, except Import, Sharing, Settings and Saved searches |
| `GET` API | Search, reference, graph, status and findings |
| `POST` API | `notes`, `highlights`, `todos`, `evidence`, `markdown-copy`, `links`, from the same origin |
| Anything else, including MCP | No |

The page hides controls that will not work. The listener enforces the rules.

`POST /api/links` saves a link as a finding of kind `link`. A DOI, PMID or PMCID in the address is looked up in Europe PMC, and only one exact match supplies a title and abstract. The linked page is never fetched. Nothing enters the library or the index until a paper is approved in Import.

`npm run test:devices` runs the desktop app with a stand-in for Tailscale and a phone-sized browser.

## Native processes

`hypothesis serve` starts three listeners on `127.0.0.1`:

| Port | Process | Role |
|------|---------|------|
| 3310 | `src/prefix-proxy.ts` | Public local entry. Tailscale Serve forwards `/hypothesis` here. |
| 3311 | Next (`next start`, or `next dev` with `--dev`) | Pages and the HTTP API. |
| 8787 | `src/mcp.ts` | JSON-RPC MCP. POST only. Bearer token in `library/mcp-token`. |

`HYPOTHESIS_PROXY_PORT`, `HYPOTHESIS_NEXT_PORT`, `HYPOTHESIS_MCP_PORT`, and `HYPOTHESIS_BASE_PATH` override the defaults. The base path is `/hypothesis`.

Tailscale Serve strips `/hypothesis` before the request reaches the machine. Next is built with `basePath=/hypothesis`, so the proxy puts the prefix back and drops a trailing slash. A request whose path is already `/mcp` goes to the MCP port with the prefix left off. MCP answers only to a localhost address, so agents cannot use it through Tailscale. `hypothesis serve --publish` requests `tailscale serve` and the Works catalog update.

Next is production mode after `npm run build`. The build sets `HYPOTHESIS_SKIP_INDEX=1` so compiling pages does not rebuild the qmd index.

## One contract, three doors

`src/contract.ts` is a never-rest `ContractDef`. `src/handlers.ts` composes the PDF and qmd services from `src/services/` with graph, project and note handlers. `src/client.ts` exposes three doors over those handlers:

| Door | Contract | Who calls it |
|------|----------|----------------|
| `hypothesisClient` | Full | The CLI and the React pages, in process. |
| `hypothesisApi` | Full | `app/api/[...path]/route.ts`, after stripping `/hypothesis` and `/api`. |
| `hypothesisReadDispatcher` | `readContract` | The MCP server. |

`readContract` is status, search, graph, legacy projects, project, reference, referenceSearch and referenceLinks. Ingest, repair, reindex, creating or editing a note, and saving a quote stay on this machine. Project writes are retired; legacy reads remain. The MCP server checks the bearer with a constant-time compare and answers `initialize`, `tools/list`, `ping`, and `tools/call`.

CLI commands are `ingest`, `index`, `search`, `repair`, `status`, `watch`, and `serve`. `bin/hypothesis` activates mise, then runs `src/cli.ts`.

## Agent access

MCP is JSON-RPC over HTTP. `src/mcp.ts` lists three groups of tools:

- **Reads** go through `readContract`. `referenceSearch` and `referenceLinks` read the derived reference graph in `src/core/reference-search.ts`. Citing sentences are cut from the stored page text. The researcher's own matches and review decisions are left out.
- **`suggestAbstracts`** is the only tool that saves anything for the researcher. `src/core/suggestions.ts` screens each item, builds its address from a DOI, PMID or https URL, skips works already staged, reviewed or in the library, and writes a run with kind `agent` under `ingestion/`. It leaves `latest.json` alone. At most 100 suggestions can wait. The agent's citation details are shown as its claims and are not copied into an approved study's source or date.
- **`lookAtScreen`, `usePointer` and `putPointerAway`** exist only in the desktop app. A request goes from the backend child to Electron's main process, then to `components/agent-pointer.tsx`. The researcher allows the pointer each time the app opens; Stop or Escape takes that away. The component has no code that clicks or types. It can follow a link inside the app, unless the researcher has typed on the page, when it asks them to press it instead. `components/pointer-screen.ts` reports the names of controls. It leaves out field contents and anything inside `data-private`, which marks private annotations, unapproved documents and peers' papers. Mark new screens that show such material. The server screens the answer before the agent sees it.

`npm run test:agent` drives all of this in Electron with a fictional library.

## Disk

`HYPOTHESIS_ROOT` is the repository unless the environment overrides it.

```
Sources/<sha256>.<ext>             exact approved local source bytes
content/references/<id>.md          assembled study or local source text
content/references/<id>/figures/    page images the layout tool kept
content/handbook/*.mdx              this handbook
content/notes/<id>.md               notebook page with optional exact quotes
content/todos/<id>.md               local Markdown checkbox and links
content/projects/<slug>/project.mdx
content/projects/<slug>/quotes.json
library/manifest.json               id → source path, sha256, method, version
library/highlights.json             private highlights and annotations, outside QMD
library/failures.json               scans and extractor failures
library/receipts.json               every import decision
library/index-status.json           last qmd update and content fingerprint
library/graph.json                  studies and citations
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

The desktop **Import sources** flow separately accepts local UTF-8 Markdown (`.md`), plain text (`.txt`) and modern Word (`.docx`). The researcher reviews the text preview and approves the exact selected bytes; changed files must be previewed again. On approval, the original bytes are stored locally in `Sources/`, and the corresponding source text is indexed. Word extraction runs locally and may simplify tables and layout; images are not OCR-screened. Review the original Word document for patient data before approval. Legacy `.doc`, macros and embedded objects are unsupported, and links are not fetched. Word extraction does not index all document content.

## Search index

In a source checkout, `hypothesis setup` installs QMD locally under `tools/.qmd` when needed; a compatible binary on PATH can also be used. The index name is `hypothesis`. Three collections cover references, handbook and notes, each with mask `**/*.{md,mdx}` so the handbook is included. The retired projects collection is removed on reindex without deleting project files.

`ensureIndex` runs on search. It hashes the relative path, size, and mtime of every `.md`, `.mdx`, and `.json` file under those three trees. A matching fingerprint skips the update. Status and doctor read state without rebuilding; `hypothesis index` forces an update. One reindex runs at a time.

Library search uses the local search handler. Cmd-K reaches it through `GET /api/search`. Both run `qmd --index hypothesis search`. An optional collection restricts ranking before pagination. Each request returns up to 20 results within the first 100, with a flag for more. The Library verifies paper passages against source blocks and the reader resolves the page, UTF-16 start and length again. Title-only results omit the jump. If QMD fails, Library can still match paper titles. Shift-Cmd-K opens a section search: notes, source titles or handbook text, depending on the current view. Those endpoints do not use qmd.

## Notebook, to-dos and project drafts

A legacy project is a folder with `project.mdx` and `quotes.json`. Project creation and editing have been retired, but the files and read-only legacy views remain available. Their appendix is derived from the saved hits and quotes.

Tiptap edits a Markdown page under `content/notes`. Front matter stores timestamps, word count, linked items, notebook quotes and optional citations. The details panel reads linked tasks separately so completion stays current. Editing a note checks its file revision and keeps its quotes. Creating or updating a note or study triggers indexing.

The reader combines private highlights with verified notebook quotes by source ID, source digest, page, UTF-16 offset and exact text. Every note keeps its original quote order. Markdown, plain text and Word imports use a single text range starting after the library wrapper. Original line endings and the author's front matter count toward positions. The reader shows sections and paragraphs for these sources and page numbers for PDFs. Private writes run under the library mutation lock and never trigger indexing.

**Cite** uses QMD keyword search on references and checks the original source text for matches. Saved highlights and title matches remain available when the index is offline. A passage citation saves or reuses a private highlight. A whole work citation needs none. Markdown links use stable `#hyp-cite-` destinations. The versioned `hypothesisCitations` field stores the draft style, works and destinations. The renderer and note writer derive labels and one reference per source in order of first use.

**Save Markdown copy** builds a separate file with `hypothesisDraft: 1`, the title, active citation records, visible prose and references. A passage records its position, length and a SHA-256 digest of its words. The copy omits private annotations, notebook targets, local paths and saved quote collections. Approval uses the existing text import gate. The review view checks the source digest and exact passage locally and keeps the reference readable on failure. It never substitutes a title match or starts a transfer.

The @ picker searches titles, quoted passages and DOI citations locally. It saves regular Markdown links. A to-do is a Markdown checkbox under `content/todos`. The app reads open tasks back from disk to show them beside the linked notes and papers. To-dos are outside the qmd collections and the MCP contract.

## Graph

`buildGraph` writes `library/graph.json`. Study nodes come from the manifest. A DOI becomes a citation node. Other source links point at the recorded target. A note links to the papers it quotes or cites and the items it mentions. Legacy projects are excluded from the active graph.

### Numbered references

The Library results and the References view of the graph use a separate versioned cache in `library/reference-graph.json`. The graph builder parses approved text locally, skips unverifiable and peer projections, and distinguishes DOI metadata from bibliography entries. DOI and PMID associations must be unambiguous. Identical bytes and confirmed copies contribute one representative bibliography per citing work. Markers in brackets resolve against numbered entries. Page-local UTF-16 offsets refer to the same text used by the reader. The reader checks the original bytes and selected span before highlighting.

The cache rebuilds from the manifest and text projections on a miss or change. It can be removed without altering sources. The local UI stores confirmed matches separately in `library/reference-matches.json`, bound to both source versions. Corrections apply to the References view and search, outside QMD and MCP. The original graph still includes notes and general DOI links. Its neighbour counts do not measure in-text citations.

### Crossref matches

For an unresolved entry without a DOI or PMID, the UI suggests editable bibliographic fields locally. An explicit search sends only the screened title, author and year to the public Crossref works endpoint. Results are limited to five candidates. The local process holds each candidate for 15 minutes, bound to the library, entry and citing source digest.

Confirmation under the library mutation lock adds the chosen DOI and title to the optional crossref list in version 1 of `library/reference-matches.json`. The UI combines a confirmed work with other entries for that DOI. Desktop lookup, offline approval and review actions use the resolved work list. The extracted graph and MCP views retain their original evidence. Undo removes only that decision. It does not delete a paper imported separately.

### Finding and reviewing cited works

**Find article** uses the one-off search after confirmation, with only the selected DOI or PMID as search terms. A unique, compatible identifier match enables public PDF retrieval. The offline route looks up the missing work in the local graph and uses its identifiers when the researcher approves a screened local PDF. Both routes use the existing import gate and QMD update. Neither sets a review decision.

The local UI reads `library/reference-reviews.json` separately from the graph. The review API serializes writes under the library mutation lock and checks the submitted revision. Each record holds a work ID, a digest of the question, the decision, its timestamp and one undo step. Search text is normalized to NFC with collapsed whitespace and lower case. The empty question represents library-wide review. Following a paper’s bibliography carries the question along. An unambiguous PMID alias preserves an earlier decision when a DOI becomes available.

A check verifies the primary copy against the retained bytes and records its source digest and file stamp. A changed stamp triggers verification on read. Missing or different bytes require another check. The private file is outside the indexed content tree, shared Markdown, exports and MCP. Include it in backups. Rebuilding the reference cache leaves it intact.

### Portable article links

The reader’s **Copy article link** action and the agent’s `referenceSearch` and `referenceLinks` results identify an article by DOI, PMID or source fingerprint. For example, `hypothesis://article/doi/10.52202/079017-1601?page=7` requests page 7 in the local edition. This is a navigation hint. Exact citation jumps still use the source hash and passage checks.

The desktop shell buffers startup and subsequent article URLs until its authenticated local server is ready. Both OS events and links pasted into Findings use the same local JSON action. Only a validated article identifier and optional page number are accepted. The server chooses the reader or Findings destination. Opening a local copy requires no online lookup. The link grants no access to another person’s files.

A missing DOI or PMID first checks the review queue. Europe PMC can supply a matching record and Crossref can supply a missing DOI title. An unresolved identifier still yields a review item. On a matching public PMC finding the app attempts a bounded preview. The normal screening, preview token and explicit approval checks apply. A fingerprint alone stays local and can match an incoming private share. Reported peer identifiers remain unverified. No peer connection, public share or paid download starts from an article URL.

### Desktop research sources

Settings writes per-provider encrypted records under the desktop profile’s services/research directory using Electron safeStorage. Account details stay in the desktop process after entry. No key is shared across profiles. A saved-source search first checks the work against the private reference graph. The desktop contacts Unpaywall or OpenAlex directly, retains short-lived selection IDs and returns display metadata. The renderer never supplies download destinations. Direct previews support approved deposit paths at White Rose, UCL, Kent and Reading, plus the OpenAlex content endpoint. Legacy White Rose paths are normalized before the request. Requests reject redirects.

The primary DOI search in Find article also checks CORE in parallel through the local /api/research/core route, including when there are no saved providers. Only the DOI goes to CORE. The route requests metadata anonymously, verifies the DOI and checks any supplied PMID for conflicts locally. It constructs CORE record and reader links from numeric IDs. An ambiguous or failed response leaves the other sources available. CORE downloads use the browser and the normal local approval flow.

The private child channel transfers the chosen PDF as base64 for local screening. Approval consumes a preview token. Only a successful import can store the original bytes, canonical identifier link, source host, provider, edition, licence and retrieval date. This flow adds no public endpoints or MCP tools. The research-access desktop smoke test uses a disposable profile and intercepted provider responses.

### University access and the retry list

Settings → Research sources accepts a public HTTPS library homepage. Desktop stores it separately from keys in the profile’s `services/university-library.txt` so changing the local server port or library preserves the link. The browser version uses origin-local storage. Both validate the address on read and write. The user opens it in the browser with no citation, referrer, cookies from Hypothesis or automated loan request. PDFs return through the local preview and approval flow.

`POST /api/reference-access` saves or removes an identifier under the library mutation lock. Saving requires a currently missing, resolved reference. The private `library/reference-access.json` stores one work ID and save time per entry. Include it in backups. Views resolve current DOI and PMID aliases, exclude available papers and apply the active citation scope and review filter. A committed PDF import clears matching entries inside its existing lock, independently of QMD availability. Damaged retry storage cannot undo an approved import. Preview and refusal leave the list alone. No scheduler, sharing payload or MCP tool uses it.

## Discovery and scheduled search

**Find new papers** calls `POST /api/research` only on explicit submission. It requests up to 25 items per selected provider without the weekly date window. Screened results combine compatible DOI or PMID matches and rank by title phrase, distinct term coverage and publication date. A bounded in-memory lookup retains selection metadata for up to 15 minutes. Both PDF approval routes use that lookup for citation details. This path writes no findings or schedules. Only saving the proposed searches in Saved searches changes the registry. The reader and legacy imports continue to accept citations without identifiers.

Saved searches are configured in `watch/registry.json`. `hypothesis watch` runs enabled searches and writes each run to `ingestion/<UTC stamp>/`; `ingestion/latest.json` identifies the latest completed run. PubMed uses ESummary for citation details and EFetch for available abstracts. Feed summaries remain labelled as such. A failed abstract fetch leaves the abstract missing. Search results are staged metadata, not imported papers.

The discovery reader combines unseen results from successful searches across runs, deduplicated by source URL, and stores review decisions in `ingestion/review.json`. A later empty or failed run does not hide earlier unseen findings. The Library opens a finding preview with its abstract, source and review controls. Later moves it to the bottom, reject hides it, and the last of those actions can be undone. Add opens PDF preview and approval rather than immediately importing.

Settings edits the weekly day, time and timezone. On macOS an opt-in LaunchAgent checks about every five minutes in the signed-in user session, including when the app is closed. It does not wake the machine. After wake or sign-in, the latest missed occurrence is run once; multiple missed weeks are combined. Settings reports activation and the last background attempt or error. The desktop scheduler is unavailable on Windows and Linux. Separately, `hypothesis watch install` configures a Linux systemd user timer; a schedule change requires reinstalling that timer.

## PDF preview and approval

The Downloads folder defaults to `Papers/` and can be changed in Settings. While Import is open, it checks for folder changes about every 15 seconds and lists screened PDFs; it does not automatically import them. Local preview reads and screens the complete text layer in memory before returning a title or labelled abstract. Its short-lived approval token binds to the file hash. Approval rereads and rescreens the file, rejects changed bytes, and passes the verified bytes to the importer for another gate check. A missing abstract is reported as missing. Desktop **Open PDF** verifies the indexed hash and gives a private temporary copy to the system PDF application.

For a selected finding, public PDF retrieval supports PubMed and PMC identifiers through the PMC public dataset. Requests are opt-in, bounded and restricted to fixed public hosts; redirects are not followed. Candidate bytes remain in memory for screening and a single-use approval. Ambiguous versions, unavailable PDFs and access restrictions fall back to opening the source or choosing a local PDF. The approved bytes go through the same import gate before any copy or QMD indexing. Refused files are not copied into the library or indexed. Automatic checks can miss sensitive data, so only published non-patient material belongs in the workflow.

## Peer sharing

The optional desktop sharing service exchanges a selected Markdown paper or note after the researcher chooses a public audience or specific recipients; MCP cannot start or receive a share. Original source files and figures are not transferred, and local PDF, Markdown, text and Word files remain ingestion sources. Word-sourced Markdown is unpaged; recipients cannot independently verify its source or fidelity. Public sharing seeds an in-memory screened snapshot using WebTorrent. Trackers, local discovery and automatic router mapping are disabled; public peer discovery uses DHT. Stopping destroys the client. Torrent-feed magnets are reduced to an info-hash identifier without tracker credentials. The receive-only public v1 path accepts one `paper.md` or `note.md` up to 4 MiB, screens it in memory, and requires review and approval before saving. Peers can see each other's IP addresses.

Specific-recipient transfers use TLS 1.3 with manually exchanged certificates pinned to selected peers. Ephemeral P-256 identities and incoming Markdown exist only in memory until approved. Both incoming papers and notes require preview and approval before saving. Received text is peer supplied: its source and fidelity to any original paper cannot be independently verified. The service has no automatic NAT traversal, and stopping it clears pending items. Screens for clinical data and obvious credentials are heuristic and cannot replace the researcher's review.

## Repair

`hypothesis repair` reads scan and encrypted rows in `failures.json`. Extractor failures are left for a person. With `XAI_API_KEY` set, the first eight pages are rendered with `pdftoppm` and sent to `grok-4.7`. A matching hash is required before transcription. Only a transcription that passes the gate is cached under `library/llm-cache` by PDF hash. The same clinical gate runs on the transcription. A pass is written with method `transcription` and is labeled as not the publisher’s text. A refusal or a still-thin result is not indexed.

## Pages

The main views are Library (`/`), Sources (`/references`), Notebook (`/notes`), Sharing (`/sharing`) and To-dos (`/todos`). The notebook renders personal Markdown without running MDX. Help renders the bundled handbook from `content/handbook`. Navigation also opens saved searches, settings, the citation graph, import history and agent setup. Legacy projects remain accessible only for read-only recovery.

## What stays outside the repo

Node 22 comes from `mise.toml`. npm installs the app. Poppler supplies `pdftotext`, `pdfinfo`, and `pdftoppm`. The layout venv supplies PyMuPDF. qmd supplies the bot index. Tailscale Serve and the Works catalog publish the bookmark. Publishing is opt-in.
