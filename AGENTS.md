# Hypothesis

This library is for published studies and personal notes and projects. The process map is [ARCHITECTURE.md](ARCHITECTURE.md). The same account is in the handbook under Architecture.

Do not save or index patient data. Do not work around the import gate. A refused file is not copied into the library, not written under `content/`, and not given to qmd.

PDF study markdown is an assembly of the PDF text layer. For other approved local imports, preserve the source text as extracted and retain the original bytes locally. Peer-supplied Markdown must preserve the supplied text and identify its source as unverified. Do not rewrite a study, do not send a successful extract to a model, and do not clean up its text. A quote that is not an exact string is a failed quote.

`hypothesis repair` is the only path that calls a model, and only for a scan that already failed extraction.

MCP and other network tools cannot change the library. Agents may search and read, and may suggest published abstracts through MCP. A suggestion passes the clinical gate and waits in Findings, outside the library and the index, until the researcher reviews it. The agent pointer may point, speak and open pages. It must never press a button, type or submit anything. The app's optional sharing feature may send a paper or note only after the researcher selects it and chooses a public audience or specific recipients. Sharing starts only when requested and can be stopped. Never share patient data, refused PDFs, credentials, or unrelated files. Incoming PDFs must pass the complete clinical gate and receive approval before library storage or indexing. Ingest, repair, and review decisions stay on this machine.

The desktop app's optional device access lets the researcher use this library from their own devices through Tailscale Serve. It is off until they turn it on, admits only the Tailscale login that owns this computer, and allows reading, notes, quotes, highlights, to-dos and links saved for review. Keep other changes, MCP and Funnel out of it.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
