# Hypothesis

A tool to support agents in converting to markdown and indexing large numbers of pdfs with citations and back-link provenance.

The running app is Lewis, a local endocrinology library for David Lewis. Studies stay in the words of the PDF. Notes, quotes, and the document he is writing live beside them.

The handbook in the app is the short account. [ARCHITECTURE.md](ARCHITECTURE.md) is the map of processes, files, and the import path. [AGENTS.md](AGENTS.md) and [RULES.md](RULES.md) are the constraints. [HANDOFF.md](HANDOFF.md) is how to continue on another machine. The layout bake-off is [docs/layout-assembly-report.md](docs/layout-assembly-report.md).

## Run

Node 22 comes from mise. qmd, Poppler, and the layout venv at `tools/.venv` are already on this machine.

```sh
npm install
npm test
npm run build
bin/lewis serve
```

`bin/lewis serve --dev` uses the Next dev server. `--no-publish` leaves Tailscale and the Works catalog alone.

```sh
bin/lewis ingest <pdf-or-folder>
bin/lewis index
bin/lewis search "subclinical hypothyroidism"
bin/lewis status
bin/lewis repair
```

The local page is `http://127.0.0.1:3310/lewis`. The tailnet bookmark is the same path on this machine’s MagicDNS name. MCP is POST `/mcp` on that host. The bearer key is `library/mcp-token`.
