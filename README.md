# Hypothesis

A local library for published research. Read papers, build a personal notebook and track follow-up work. Quotes link back to the exact words on the original page.

## Desktop app

Download the archive for your computer and extract it completely. The app includes Electron, PDF conversion and qmd keyword search. You can work offline without Strata or a separate runtime installation.

| Platform | Archive | Open |
| --- | --- | --- |
| macOS, Apple Silicon | `Hypothesis-darwin-arm64.zip` | `Hypothesis.app` |
| Windows x64 | `Hypothesis-win32-x64.zip` | `Hypothesis.exe` inside the extracted folder |
| Linux x64, glibc | `Hypothesis-linux-x64.tar.gz` | `./Hypothesis` inside the extracted folder |

These are development builds. The Mac bundle has a local ad hoc signature and no notarization. The Windows executable is unsigned. Linux requires a graphical desktop with Chromium sandbox support and the usual Electron system libraries.

1. Choose **Import PDFs → Open Papers folder** and put published PDFs there.
2. Choose **Import Papers folder**, then **View library**. Leave originals in place so PDF links keep working.
3. Select text on one page. Pick **New note** or an existing note, add a comment if you like, then choose **Save to notebook**.
4. In **Notebook**, open the note and follow its page link. The highlighted words take you back to the note. Each page can hold quotes from several papers.
5. Use **To-dos** to track follow-up work. Type `@` and part of a paper title, note, DOI or quoted passage to choose a link. You can also choose **Check citation** on a quote.

The notebook is a live Fumadocs handbook built from `content/notes/`. Use the Tiptap formatting toolbar for headings, lists, emphasis and quotations. The right panel shows the word count, linked items, citations and tasks. Mentions are ordinary Markdown links. Each quote records the page, original text, character offset and PDF hash in the note’s YAML. The reader warns if the source no longer matches. To-dos are Markdown checkboxes in `content/todos/`, outside the agent search index.

**Menu → Searches** opens the saved search list. A new desktop library starts with an empty list. Existing searches stay on disk.

**Menu → Project drafts** keeps the existing numbered citation editor available. To save a quote for a draft, select text in a paper and expand **Use in a project draft**.

**Only import published material.** Never put patient records, clinic letters or other private files in the input folder. The clinical gate catches some identifiers and cannot guarantee that a file is safe.

## Files and backups

**Library → Open Library Folder** opens `Hypothesis Library` under your home folder. Back up that whole folder. It contains `Papers/`, plain Markdown and MDX under `content/`, figures, project files and import records under `library/`. Open the Markdown folder directly from the same menu. The manifest records absolute paths, so restore to the same location. Replacing the app leaves this folder alone.

The app keeps its own qmd configuration, SQLite index, index status and local MCP token under the Electron profile’s `services/` folder. These are separate from the library and from any system qmd installation. Searches check for changes to Markdown on disk. If the index is missing, the next search or status check rebuilds it.

## Connect a local agent

Keep the desktop app open. In a trusted agent that supports MCP over HTTP, add a server using **Agents → Copy MCP URL** (`http://127.0.0.1:8787/mcp`). Use **Agents → Copy Bearer Token** to fill the agent’s secret field. For a client that takes headers, set `Authorization` to `Bearer <token>`. Keep the token out of prompts and source control.

The agent can read projects and references, search the same qmd index, and inspect the graph and status. An agent connected to a cloud model may send material it reads to its provider. Only give access to an agent you trust with the entire library. Agents cannot import, repair, save quotes or edit files through this endpoint. Quitting the app stops the service. If another process owns port 8787, the Agents menu shows that MCP is unavailable. Close the other service and reopen the app.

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

Use Node 22 or newer, Python 3.12 and Poppler. Install qmd on PATH for search. Conversion tests work without qmd.

```sh
npm ci
python3.12 -m venv tools/.venv
tools/.venv/bin/python -m pip install -r tools/requirements.txt
npm test
npm run test:corpus
npm run build
bin/hypothesis serve
```

The native server uses the same [local address](http://127.0.0.1:3310/hypothesis). Use `--dev` for development. Only `--publish` requests Tailscale Serve and a Works bookmark.

```sh
bin/hypothesis ingest examples/pdfs
bin/hypothesis index
bin/hypothesis search "subclinical hypothyroidism"
bin/hypothesis status
bin/hypothesis watch
bin/hypothesis watch status
bin/hypothesis watch install
```

`hypothesis watch` runs the searches in `watch/registry.json` and writes `ingestion/<timestamp>/`. The install command enables the weekly timer from the schedule in that file.

`npm run test:corpus -- --extended` adds seven public PDFs on the first run and checks each download against [the fixture manifest](examples/corpus.json). Conversions run in a temporary library. See the [conversion report](docs/layout-assembly-report.md) for results and limitations.

Scan repair is optional. With an API key, `bin/hypothesis repair` sends images of up to eight pages of a previously failed scan to an external transcription service. Review the scan queue before using it. Desktop builds leave scan repair disabled.

See [Architecture](ARCHITECTURE.md), [migration notes](HANDOFF.md), [import rules](RULES.md) and [agent instructions](AGENTS.md). Published PDFs retain their original attribution and licenses.
