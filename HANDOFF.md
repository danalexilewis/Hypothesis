# Moving an installation

The public app, CLI, environment prefix, default URL path and qmd index now use **Hypothesis**. Update scripts to use `bin/hypothesis`, rename environment variables with the `HYPOTHESIS_` prefix and replace bookmarks with `http://127.0.0.1:3310/hypothesis`. Rebuild the Next app after changing its base path.

## Existing library

1. Stop the old server and back up the original PDFs, `content/` and `library/`. Keep these private. Do not copy the bearer key between machines.
2. On the same machine keep the original paths. Reimporting with the new assembler upgrades older studies once. Manual links survive. Review saved quotes after an upgrade because exact text can move. Run `bin/hypothesis index` to create the renamed index.
3. A move to a different filesystem changes absolute paths in the manifest. For a fresh [desktop library](README.md#desktop-app), choose **Library → Open Papers Folder**, put published originals there and import them. Older portable builds used `Data/` and `Papers/` beside the executable. Back up both folders first. Keep the old library separate until you have checked reference IDs and quote hashes. The launcher does not migrate or merge old installations.
4. On a native installation, reimport any old scans before attempting repair. A scan without a matching recorded hash cannot be sent for transcription.

## Service boundaries

The app composes the PDF and qmd services in `src/handlers.ts`. Both use the existing typed contract and local files. The PDF service owns ingest, receipts and repair. The qmd service owns status, search and reindexing. Only read operations appear in the MCP contract.

Strata is a development tool for describing and checking the app, not a client or a dependency required to run it. The Electron app runs Next and a read-only MCP service locally. The current source layout still needs an assessment against Strata's app and Electron conventions; preserve the import gate and local index when making those changes.

## Verification

Follow [the development setup](README.md#development), then run `npm run test:corpus -- --extended`. The [report](docs/layout-assembly-report.md) explains the two historical formatting misses. PyMuPDF is the default layout engine. Docling remains an optional comparison tool.
