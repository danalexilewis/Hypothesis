# Hypothesis

A local library for published research. Read papers, build a personal notebook and track follow-up work. Quotes link back to the exact words on the original page.

## Open articles from chat

Choose **Copy article link** in a paper, or use the `articleLink` returned by the agent’s `referenceSearch` and `referenceLinks` tools. For example, `hypothesis://article/doi/10.52202/079017-1601?page=7` requests page 7 of the recipient’s copy. Page numbers may differ across editions.

Launch the packaged app once to enable links. If a chat blocks custom schemes, paste the Hypothesis link or the public DOI or PubMed URL into the library search bar and press Enter. Each library resolves the DOI or PMID locally first. For a missing work Hypothesis looks up the identifier in Europe PMC, then Crossref for missing DOI metadata, and opens a finding for review. When a public PMC PDF is available, Hypothesis screens it before showing a preview. Approval is required to add and index it.

Without a publication identifier, the link uses the original file’s SHA-256 fingerprint. It can match an identical local file or a source reported by a peer. It cannot retrieve private files from the sender. Peer copies remain labelled unverified.

## Research sources

Choose **Find article** on a missing reference and start a DOI search. Hypothesis checks [CORE](https://core.ac.uk/) automatically alongside the sources shown. No CORE account or API key is needed. Open the linked record or reader to check the edition. Download a permitted copy and choose the local PDF for review.

**v1 release reminder** — Contact [CORE](https://core.ac.uk/about#contact) when Hypothesis reaches v1 to confirm licensing, attribution and usage limits for a distributed research discovery app. [Section 3 of CORE’s terms](https://core.ac.uk/terms) addresses developers of discovery tools. Public API access alone does not establish permission for distribution.

## Desktop app

Download the archive for your computer and extract it completely. The app includes Electron, PDF conversion and qmd keyword search. You can work offline without Strata or a separate runtime installation.

| Platform | Archive | Open |
| --- | --- | --- |
| macOS, Apple Silicon | `Hypothesis-darwin-arm64.zip` | `Hypothesis.app` |
| Windows x64 | `Hypothesis-win32-x64.zip` | `Hypothesis.exe` inside the extracted folder |
| Linux x64, glibc 2.30 or later | `Hypothesis-linux-x64.tar.gz` | `./Hypothesis` inside the extracted folder |

These are development builds. The Mac bundle has a local ad hoc signature and no notarization. The Windows executable is unsigned. Linux requires a graphical desktop with Chromium sandbox support and the usual Electron system libraries.

1. Open **Library** to search or resume reading. Choose **Findings** in the top bar to review results from saved searches. Select a finding to read its abstract and open its source. Use **Review** to move through findings: swipe left or press Left for later, swipe up or press Up to reject, and swipe right or press Right to open the add-paper flow. The last later or reject action can be undone. Missing abstracts are labelled; a citation is not an abstract.
2. Choose **Add paper** to preview the selected finding. **Find public PDF** can retrieve a PDF for supported PubMed or PMC links from the public PMC dataset. If one is unavailable, access is needed, or there are multiple candidate versions, open the source or choose a local PDF. No PDF is added until you approve it.
3. Alternatively, open **Import sources**, choose a PDF, or select one under **Downloads to review**. In **Settings → Downloads**, choose a folder to check for PDFs; it defaults to the library’s `Papers/` folder. While the import view is open it checks for changes about every 15 seconds; files are never imported automatically. Preview shows available title, page count and a labelled abstract after screening the entire text layer. If the file changes before approval, preview it again. Once a paper passes screening, its DOI is sent to Crossref to fill in the title, first author and publication date; check them before adding.
4. In **Import sources**, you can also choose a local UTF-8 Markdown (`.md`), plain text (`.txt`), or modern Word (`.docx`) file. Review the full text preview and approve it before saving. The exact original bytes stay in the local library, and the source text is indexed. **Open verified copy** opens a temporary copy; edits to that copy do not update the library. Markdown and text files are limited to 4 MiB; Word files to 20 MiB, with additional extraction limits. Word text is extracted locally; tables and layout may be simplified, and images are not OCR-screened. Review the original Word document for patient data. Legacy `.doc`, macros and embedded objects are not supported, and links are not fetched.
5. Select a passage, right-click and choose **Highlight**, or press **Alt+H** (**Option+H** on a Mac). Click the highlight to write a private annotation. **My highlights** lists the passages in order. **Save to notebook** adds a quote to a new or existing note.
6. In a note, select a claim and choose **Cite**. Search your sources, compare the original words and choose **Cite passage** or **Cite whole work**. Click a citation to check the evidence. Choose **Return to draft** to resume writing.
7. **Save Markdown copy** exports the current text, citations and references. Open the copy through **Import sources** in a second library. Approve the identical study there to inspect the same passages offline. Private annotations and saved quote collections stay in the first library.
8. Use **To-dos** for follow-up work. Type `@` and part of a paper title, note, DOI or quoted passage to choose a link. You can also choose **Check citation** on a quote.

The notebook reads and saves Markdown in `content/notes/`. Use the formatting toolbar for headings, lists, emphasis and quotations. The details panel shows the word count, linked items, citations and tasks. Mentions are ordinary Markdown links. Each quote records the original text, character offset and source hash in the note’s YAML, plus the page for a PDF. The reader warns if the source no longer matches. To-dos are Markdown checkboxes in `content/todos/`, outside the agent search index.

**Saved searches** manages PubMed, Europe PMC and feed queries; a new desktop library starts with an empty list. **Settings** controls the weekly day, time and timezone. On macOS, background searching can be enabled for the signed-in user, even while Hypothesis is closed. It checks about every five minutes, does not wake the Mac, and combines missed weeks into one catch-up run after wake or sign-in. Background scheduling in the desktop app is currently macOS only; the source-checkout CLI also supports a Linux systemd user timer. Check Settings for status and errors. Earlier unseen results remain available across empty or failed runs, with duplicate links combined.

**Sharing → Send** exchanges an explicitly selected Markdown paper or note with a public audience or a specific peer. Original source files and figures are not transferred; PDFs and other source files remain local. Word-sourced Markdown is unpaged, and the recipient cannot independently verify its provenance or fidelity. Share only material you have permission to distribute; never share patient data, refused PDFs, credentials or unrelated files. Public copies can be redistributed and cannot be recalled; direct sharing uses manually exchanged, verified certificates and reachable addresses. Peers can see your IP address. In **Sharing → Receive**, a magnet identifier can start a receive-only download for review. The public v1 receiver accepts one `paper.md` or `note.md` up to 4 MiB, uses DHT without trackers, and does not upload pieces while downloading. Received Markdown is supplied by a peer, whose source and fidelity to any original cannot be verified; review the full text and approve it before saving. See [sharing help](content/handbook/sharing.mdx) for setup and safeguards.

Project drafting has been retired. Existing project files are preserved and remain available through their legacy read-only URLs; see [project recovery](content/handbook/projects.mdx).

**Only import published material.** Never put patient records, clinic letters or other private files in the input folder. The clinical gate catches some identifiers and cannot guarantee that a file is safe.

## Files and backups

**Library → Open Library Folder** opens `Hypothesis Library` under your home folder. Back up that whole folder. It contains `Papers/` (PDFs waiting to be added), a folder for each paper under `content/references/` named by year, first author and title, with its Markdown, original PDF, figures and a `paper.json` of its details, other original documents under `Sources/`, plain Markdown and MDX under `content/`, figures, project files and import records under `library/`. Open the Markdown folder directly from the same menu. The manifest records absolute paths, so restore to the same location. Replacing the app leaves this folder alone.

The app keeps its own qmd configuration, SQLite index, index status and local MCP token under the Electron profile’s `services/` folder. These are separate from the library and from any system qmd installation. Searches check for changes to Markdown on disk and rebuild a missing index. Status and doctor report state without rebuilding it.

## Connect a local agent

Keep the desktop app open. In a trusted agent that supports MCP over HTTP, add a server using **Agents → Copy MCP URL** (`http://127.0.0.1:8787/mcp`). Use **Agents → Copy Bearer Token** to fill the agent’s secret field. For a client that takes headers, set `Authorization` to `Bearer <token>`. Keep the token out of prompts and source control.

The agent can read legacy projects and references, search the same qmd index, and inspect the graph and status. An agent connected to a cloud model may send material it reads to its provider. Only give access to an agent you trust with the entire library. Agents cannot import, repair, save quotes or edit files through this endpoint. Use the agent indicator to turn the local service on or off. If another process owns port 8787, the indicator reports an error; free the port and turn it on again. Quitting the app stops the service.

## Build desktop bundles

The full build runs on an Apple Silicon Mac with Homebrew Poppler, Node 22.12 or newer, npm, Python 3.12 or newer, uv, curl, Xcode command line tools and Docker with Linux x64 support. The builder downloads the runtimes. Docker supplies Linux Poppler during packaging.

```sh
npm ci
npm run export:desktop
```

The three archives and unpacked apps appear in `library/desktop/`. Use `npm run export:mac`, `npm run export:windows` or `npm run export:linux` for one target. The Windows and Linux builds can also run on Linux. Only the Linux target uses Docker. The build copies the handbook and runtime files from an allowlist. Private libraries, credentials and existing indexes stay out of the bundles.

To test a packaged app, quit it first and free port 8787. Run the smoke test in the bundled Node runtime from the repository root. On Linux substitute the path to the Linux executable.

```sh
ELECTRON_RUN_AS_NODE=1 library/desktop/Hypothesis-darwin-arm64/Hypothesis.app/Contents/MacOS/Hypothesis tools/desktop/smoke.cjs
```

On Windows in PowerShell, run these commands from the repository root with the extracted app under `library/desktop/`.

```powershell
$env:ELECTRON_RUN_AS_NODE = "1"
try { & ".\library\desktop\Hypothesis-win32-x64\Hypothesis.exe" tools/desktop/smoke.cjs }
finally { Remove-Item Env:ELECTRON_RUN_AS_NODE }
```

## Development

Use Node 22.12 or newer, Python 3.12 and Poppler. The setup command installs QMD 2.9.0 and the PDF layout tools locally when needed; it reports any remaining prerequisites. It does not import papers or index your library.

```sh
npm ci
npm run hypothesis -- setup
npm run hypothesis -- doctor
npm run dev
```

`npm run dev` opens the Electron app with a live Next development server. It keeps its development library and profile under `library/desktop-dev/`, separate from the installed desktop app and the checkout's library. Set `HYPOTHESIS_DEV_HOME` to use another development home. Close the window or press Ctrl-C to stop the app and its backend. Startup reports missing or broken prerequisites; `npm run hypothesis -- doctor --json` provides a machine-readable check.

Run `npm run dev:demo` to import four example studies into that same development library, then open `npm run dev`. Set `HYPOTHESIS_DEV_HOME` consistently for both commands if using a different development home. The command reads the PDFs in `examples/pdfs/` in place and uses the normal clinical gate and indexing path. Re-running it records unchanged imports without rewriting the studies. It needs the PDF tools installed by setup; refused files and extraction failures are reported and are not indexed. This command does not repair scans or call a model.

Use `npm run dev:web` for the original browser-based server at [http://127.0.0.1:3310/hypothesis](http://127.0.0.1:3310/hypothesis). This uses the checkout's library and does not open Electron. The desktop development backend and browser server both normally use MCP port 8787; when it is busy the desktop app starts without MCP.

```sh
npm test
npm run test:desktop-dev
npm run test:critical-path
npm run build
npm run test:reader
npm run test:torrent-ui
npm run test:corpus
bin/hypothesis serve
```

The reader and torrent UI tests require a Playwright Chromium installation (`npx playwright install chromium`), or `CHROMIUM_BIN` pointing to a compatible Chromium executable. The critical-path and `npm run test:peer-ui` tests launch Electron and use disposable data. After building a macOS app at the default validation path, `npm run test:scheduler-native` briefly installs and removes a temporary user LaunchAgent and runs an empty search schedule.

The native server uses the same [local address](http://127.0.0.1:3310/hypothesis). Use `--dev` for development. Only `--publish` requests Tailscale Serve and a Works bookmark.

Hypothesis is a standalone Electron app using Next routes and a local backend. Strata is not a runtime dependency. The [desktop experience brief](docs/plans/strata-desktop-experience-brief.md) records the broader direction and open questions; the earlier [reliability plan](docs/plans/desktop-reliability-and-experience.md) remains available.

```sh
bin/hypothesis ingest examples/pdfs
bin/hypothesis index
bin/hypothesis search "subclinical hypothyroidism"
bin/hypothesis status
bin/hypothesis watch
bin/hypothesis watch status
bin/hypothesis watch install
```

`hypothesis watch` runs the searches in `watch/registry.json` and writes `ingestion/<timestamp>/`. On Linux, the install command enables a systemd user timer from that schedule; reinstall it after changing the day or time.

`npm run test:corpus -- --extended` adds six public PDFs on the first run and checks each download against [the fixture manifest](examples/corpus.json). Conversions run in a temporary library. See the [conversion report](docs/layout-assembly-report.md) for results and limitations.

Scan repair is optional. With an API key, `bin/hypothesis repair` sends images of up to eight pages of a previously failed scan to an external transcription service. Review the scan queue before using it. Desktop builds leave scan repair disabled.

See [Architecture](ARCHITECTURE.md), [migration notes](HANDOFF.md), [import rules](RULES.md) and [agent instructions](AGENTS.md). Published PDFs retain their original attribution and licenses.
