# Hypothesis desktop experience

Create a fast, intuitive standalone Electron app for exploring research, reading sources and working with notes. The experience should feel considered and effortless, with the clarity and responsiveness of a good native Mac app. Iterate Hypothesis directly without waiting for Strata to change.

## In scope

- Evolve Hypothesis as its own Electron app and move away from Fumadocs. Do not make progress depend on a Strata refactor or Strata evolution.
- Always start with the latest new sources found by scheduled searches, followed by search. Make the new findings useful without forcing a research sequence.
- Keep unseen findings from multiple scheduled runs visible until reviewed, with duplicates combined. A later empty or failed run must not hide earlier unseen findings.
- Offer a swipe-style review mode that presents abstracts as a stack of findings. Abstracts are central to the review. Swipe right to add to the library, left to put a finding at the bottom for later, and up to reject. Handling of missing abstracts needs to be defined.
- Selecting a new finding opens a preview first. From there, the researcher can open the paper or choose to add it to the local library. When adding, try to obtain an available PDF and offer a local-file fallback; all PDFs go through the existing import gate.
- Show completed PDFs found in the watched folder for the researcher to choose; do not import them automatically. Investigate a two-stage flow: first gather citation metadata and an abstract from available metadata or a limited front/back page scan, then, after selection, process and index the full paper. Treat the page count and extraction method as research questions, not fixed rules.
- Investigate discovery and access across the public web, feeds, paid journals, signed-in private spaces and torrents. Identify which integrations are feasible and how the researcher connects and controls them; preserve the project's data and network constraints.
- Track torrent feeds and watch a user-specified local folder for downloads. Public sharing and direct transfers of selected papers and notes are active. The app can receive one Markdown paper or note from a public v1 torrent for screening and review; public swarm reachability remains unverified. Original source files and figures are not transferred; PDFs and other source files remain local. Word-sourced Markdown is unpaged and unverified for recipients. Following researchers, invites and public discovery remain deferred. Notes stay private until deliberately shared; each item requires a clear recipient or public audience choice, and every incoming PDF must pass the existing import gate before entering the library or QMD.
- Put scheduled-search behavior in Settings, including background operation and what happens when the computer sleeps or a run is missed. Background searching is wanted; waking the computer to run is acceptable. The available controls and platform behavior still need design and verification.
- Assess architecture and performance against suitable desktop best practices, then iterate where the experience falls short.
- Use a Solarized-inspired appearance, with less green; retain system, light and dark choices.
- Plan realistic walkthrough recordings of startup and navigation, review them for visual and interaction quality, and iterate until the agreed quality bar is met. Use synthetic or permitted public demo data.
- Support researchers moving freely between searching, reading, exact source passages, notes and follow-ups without a compulsory process.
- Preserve the local library, patient-data prohibition, import gate, exact quotes and other requirements in [AGENTS.md](../../AGENTS.md). MCP and other network tools remain read-only. The recorded authorization covers only the app's narrow peer-sharing exception.
- Build on the prior [architecture and performance review](research-workspace-performance.md) while addressing the user’s decision to leave Fumadocs.

Before implementation, scheduled searches staged titles, links and summaries separately from imported PDFs, the timer was a Linux systemd user timer, and a latest-run pointer could hide earlier findings after an empty or failed run. The discovery queue now retains unseen findings, and macOS offers opt-in background scheduling. Equivalent desktop scheduling on other platforms remains outstanding.

PubMed discovery now uses [NCBI EFetch](https://dataguide.nlm.nih.gov/eutilities/utilities.html) to retrieve abstracts and also supports [Europe PMC](https://dev.europepmc.org/RestfulWebService). Abstracts are not available for every record; citation summaries are not presented as abstracts. Source-specific attribution and reuse terms remain relevant.

The gate examines the extracted text layer across the PDF before it accepts a study. Preview performs the same full-document screening before showing details, and it does not send successfully extracted PDF text to a model.

First-stage PDF preview avoids the full layout and figure pass, screens the entire text layer, and keeps candidate text transient and out of receipts and QMD. Approval is bound to the exact PDF bytes and rechecks the gate. Refused replacements and unchanged imports have regression coverage.

**Import sources** also accepts local UTF-8 `.md`, `.txt` and modern `.docx` files. Researchers review extracted text before approval; exact original bytes are stored locally and the source text is indexed. Word extraction is local and may simplify tables and layout. Images are not OCR-screened, so the original must be reviewed for patient data. Legacy `.doc`, macros and embedded objects are unsupported; links are not fetched.

For paid journals, an institutional resolver or publisher link may let the researcher use their existing access. Direct integrations would need a supported access method and careful handling of credentials. Torrent transfer is a separate question from feed discovery, since peer-to-peer clients may share data with others while the current project rules require network tools to be read-only.

Peer-to-peer exchange among researchers is active for public sharing and direct transfers. Researchers choose papers and notes explicitly and choose specific people or a public audience; unshared notes stay private. Rights, access controls, identity and accidental disclosure remain design constraints. The in-app torrent receiver is limited to a public v1 torrent containing one `paper.md` or `note.md` of at most 4 MiB and does not use trackers. Received Markdown is peer supplied, and its source and fidelity to any original are unverified; the researcher reviews it before saving. Peers can see your IP address. Proposed metadata must comply with the existing restrictions on model calls and preserve the source text.

## Decisions and remaining questions

- The last later or reject action can be undone. A finding without an abstract says so; a citation is not labelled as an abstract.
- Preview screens the entire text layer in memory, labels a missing abstract, and binds approval to the exact PDF bytes. A changed file must be previewed again.
- Public and specific-recipient transfers are separate, explicit actions. Public copies can be redistributed; specific-recipient transfers require manually verified certificates. The researcher must confirm their rights to share; automated licence and DRM detection are not implemented.
- The previously authorized narrow network-rule exception for explicit app sharing is active. Subscription services and signed-in spaces still need service-specific access decisions; the current fallback opens the source in the researcher's browser and accepts a local PDF.
- The macOS schedule is opt-in, does not wake the computer and catches up missed runs after wake or sign-in. Packaged login/wake behavior and desktop scheduling on Windows and Linux still need platform verification or implementation.
- Reproducible recordings and local timings provide a baseline. Measurable performance targets across devices and large libraries still need to be agreed and measured.

## Execution record

| Outcome | State | Evidence or remaining work |
| --- | --- | --- |
| Desktop shell, notes, sources and handbook without Fumadocs | Verified | App-owned routes and system/light/dark themes; real Electron walkthrough and reader/critical-path checks. |
| Discovery stack and persistent findings | Verified | PubMed EFetch and Europe PMC abstracts, feed review decisions, persistence and bounded incremental cache; desktop interaction and regression checks. |
| Safe two-stage PDF preview and selected downloads | Verified | Full-document in-memory screening, approval bound to exact bytes, watched-folder review and QMD import; packaged smoke and reader checks. |
| Scheduling in Settings, including missed runs | Partially verified | An isolated macOS LaunchAgent ran the packaged scheduler and a catch-up run, then was removed. Actual sleep/wake and sign-in transitions were not exercised. Windows and Linux desktop scheduling are unavailable. |
| Public sharing and direct transfers | Partially verified | The packaged Mac app started and stopped a synthetic public share and exchanged a paper and note with a local authenticated peer. A production UI test received a synthetic Markdown torrent through review and QMD. Original source files and figures are not transferred; Word-sourced Markdown is unpaged and unverified for recipients. Public swarm reachability and other target platforms still need verification. |
| Integration, performance and real walkthrough | Partially verified | Development and packaged Electron walkthroughs, packaged backend smoke, reader and critical-path checks passed; the 10-PDF corpus yielded 102 images and 48 tables with no dropped fragments, plus two documented metadata misses. Mac login/wake and Windows/Linux runtimes remain unverified. |

QMD rebuilds now coalesce callers, recheck for edits made during indexing, and report an incomplete index after bounded retries. Collection paths are checked against the selected library before an update; search surfaces an explicit warning if results may be stale. On an Apple M1 Max with Node 26, a warm scan of 1,000 synthetic notes over 20 samples measured serial p50/p95 of 28.34/48.13 ms and bounded concurrent p50/p95 of 14.34/27.09 ms. This measures file metadata scanning only, not QMD or UI latency. Run `npm run benchmark:fingerprint` to repeat it on another machine.

Baseline before implementation: `npm test` passed, 17 files and 62 tests. The working tree already contained changes from this project; preserve them.

`npm audit --omit=dev --audit-level=high` currently reports the unpatched [GHSA-2p57-rm9w-gvfp](https://github.com/advisories/GHSA-2p57-rm9w-gvfp) in `ip`, pulled in through WebTorrent's tracker dependency. Hypothesis disables trackers; the advisory remains in the installed dependency tree.

### Authorized narrow network-rule change

Keep MCP and other network tools read-only. The app's sharing feature may send a paper or note only after the researcher selects it and chooses a public audience or specific recipients. Sharing starts only when requested and can be stopped. Never share a refused PDF, patient data, credentials, or unrelated files. Incoming PDFs still require full-document screening and explicit approval before library storage or QMD indexing. Private transfers must enforce recipient access, and public sharing must be clearly identified. The user approved this narrow exception during implementation.
