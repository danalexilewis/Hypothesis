# Research workspace: architecture and performance

Date: 2026-12-28. This is an evidence-informed proposal, not a requirement that researchers follow a prescribed sequence. The research is a targeted review, not a systematic review of researcher behavior.

## Context

Hypothesis combines a local PDF importer, exact-page quotations, Markdown notes and tasks, QMD search, a Next server and an Electron shell. Fumadocs supplies the notebook, Sources and Help layouts, a second search interface, theme and navigation; the research data and reader are custom. It is not established that Fumadocs alone causes the reported glitches. [The feature review](../feature-review.md) records the currently tested workflows. Existing uncommitted work must be preserved.

The user reports a glitchy, slow interface and wants the app to communicate a useful research flow without enforcing one. Assume both exploratory reading and more formal reviews matter; their needs differ. Large changes below are proposals, with migration and verification before removal of the old implementation.

Research, accessed 2026-12-28:

- An [ISPOR task force report](https://www.sciencedirect.com/science/article/abs/pii/S1098301526026422) reviewed 115 empirical studies through July 2025. It found task-specific support for assisted screening and first-pass extraction with explicit human oversight, and weaker evidence for autonomous synthesis and risk-of-bias decisions. This concerns systematic reviews, not every academic activity.
- [Schroeder et al.](https://arxiv.org/abs/2410.07362) interviewed 20 qualitative researchers, who described potential uses across research stages alongside concerns about participant interests, appropriateness and intentional use. This is a small qualitative sample, and only the abstract was reviewed here. Its interview-data use cases are outside this library's patient-data restriction.
- [Clark et al. (2025)](https://doi.org/10.1017/rsm.2025.16) reviewed 19 studies and found substantial variation and high or unclear risk of bias in many studies. They caution against unsupervised generative AI in evidence synthesis. The reported error rates depend on the studies and methods assessed; they are not an accuracy estimate for Hypothesis.
- [PRISMA 2020](https://www.prisma-statement.org/s/PRISMA_2020_checklist-ab3g.pdf) asks authors of systematic reviews to report sources, search dates, strategies and the use of automation. Optional local search records could help researchers reconstruct their work, but do not make a review PRISMA-compliant or guarantee an external search can be repeated.

Interpretation: allow people to move freely among questions, sources, passages, notes and follow-ups. Make provenance, coverage and failure visible. The current product restrictions are narrower than the research literature: no new model-assisted extraction, summaries, screening or other model call is authorized here.

## Constraints

- [AGENTS.md](../../AGENTS.md) controls patient-data exclusion, the import gate, publisher text preservation and exact quotes. Never pass a refused file to QMD or copy it into the library. Do not send a successful extract to a model. Only `hypothesis repair` may call a model, and only after a scan has failed extraction. Network tools are read-only; ingest, repair and saving quotes remain local. None of the proposals relax these rules.
- Preserve local files, revisions, references, page/offset/hash evidence, deep links and the read-only MCP boundary described in [ARCHITECTURE.md](../../ARCHITECTURE.md). A future change that could expose successful extracts to a model requires a separate change to the governing rules; it is outside this plan.
- Keep desktop and browser development workable, including keyboard, screen-reader and narrow-window navigation, OS appearance, base paths, local isolation and packaged operation. Read the installed Next documentation before implementation.
- No automatic sequence, forced project, rewrite of an imported study, new cloud service or silently changed export. Existing notes and legacy projects remain recoverable.

## Outcomes

**First delivery:** a researcher can find and open a source, verify a page, keep an exact passage, write or link a note, and return to it without being blocked by indexing or misled by a missing search result. Startup and background work visibly explain their state. Baseline and target latency measurements are recorded on named hardware and corpus sizes.

**Later delivery:** one coherent research workspace offers optional ways to collect and revisit evidence, search history and follow-ups, while users can start anywhere. A user can tell what a result is based on and what the app or connected agent can access. Interface and storage changes preserve existing data and are measured against the first delivery.

## Current findings and evidence

| Finding | Evidence and limitation | Proposed response |
| --- | --- | --- |
| Search may hide errors and discard valid backend hits. | [Commander](../../components/commander.tsx) previously treated network failures as empty results and cmdk could filter QMD results again. This turn changes those states; verify via Electron. | P1: show loading/error, keep backend ranking, distinguish search scopes. |
| Searches perform repeated work. | [QMD service](../../src/services/qmd.service.ts) checks the QMD process and [ensureIndex](../../src/core/library.ts) fingerprints the library before search; typing can issue requests after 180 ms. A browser abort does not establish that a spawned QMD process stopped. Stale indexes rebuild before returning. | P2–P3: measure end-to-end and coalesce/index in background with explicit freshness. |
| Note navigation reads every note. | [notes.ts](../../src/core/notes.ts) formerly read notes serially. On this Mac, five warm synthetic runs of 400 small notes took 21–23 ms before and 11–13 ms after bounded concurrent reads. This excludes React rendering, larger files and cold disks; it does not prove the reported glitch is fixed. | P1 implemented bounded reads; P2 measures actual interaction at larger sizes. |
| Reader cost can grow with library and paper size. | The [reference page](../../app/references/[...id]/page.tsx) loads the notebook, and [study view](../../components/study-view.tsx) renders paper content and annotations. [Connections](../../components/connections.tsx) derives backlinks from files. Complexity risk is inferred; no reader latency profile yet. | P2/P5: profile and then index targeted relationships or render pages incrementally. |
| Multiple search interfaces imply different scope. | [Providers](../../components/providers.tsx) routes the Fumadocs shortcut to notebook content, source titles or Help by location; Library and Cmd-K use QMD. | P4: one obvious full-text search with explicit filters; optional local find within the open item. |
| PDF responses read and hash entire files. | [PDF route](../../app/pdfs/[...id]/route.ts) validates bytes before serving. Memory and latency risk is inferred, not measured. | P5: measure; only stream or use ranges with a design that preserves verification of bytes actually served. |
| Batch import and startup can feel frozen. | [Import forms](../../components/import-forms.tsx) wait for the full operation; [desktop main](../../tools/desktop/main.cjs) opens a window after backend readiness. No timing collected yet. | P6: measured progress and visible startup, without bypassing the gate. |

## Outputs and interfaces

| Horizon | Output | Acceptance evidence |
| --- | --- | --- |
| First | Baseline and repeatable synthetic workload for open/search/read/edit/import and startup; UI states and two low-risk fixes | Report machine/runtime, data shape, warm/cold runs and p50/p95; tests cover visible errors and note ordering. Do not benchmark private files. |
| First | Unified search proposal and prototype | Labels make scope and QMD/index readiness unambiguous; results retain source/page provenance and existing links. |
| Later | Research workspace prototype, optional reading/collection and search history | Job stories below are independently doable in any order; validated by a researcher, with no mandatory funnel. |
| Later | Migration/compatibility report and updated docs | Existing files, quotes, source hashes, deep links, local MCP and desktop startup survive upgrade and rollback. |

Material interfaces: (1) UI ↔ local search: query, scope, ranked hits, source/page link, index freshness and explicit error; no false empty result. (2) library ↔ index: gated source files only, indexed revision/fingerprint and failure recovery; a completed rebuild must not miss a concurrent write. (3) reader ↔ notes: exact characters, page, offset, PDF hash and stale-source behavior remain unchanged. (4) local MCP ↔ agent: read-only contract, bearer protection and existing disclosure restrictions; changes to tools need compatibility tests. (5) renderer ↔ Electron main: narrow validated IPC; no credentials in renderer. Fumadocs is a UI dependency, not the source of truth for library records.

## Job stories and design direction

- When I encounter a paper or question, I can add a source or make a note immediately, without creating a project.
- When I search, I can tell whether I am searching the whole library or just a title/page, see whether the index is ready, and get back to the exact source.
- When I read, I can move between PDF and extracted page, preserve an exact passage and record why it matters, without losing my place.
- When I return later, I can browse sources, notes and open follow-ups independently, and optionally group or revisit them without a required workflow.
- When I prepare a formal review, I can optionally record search source, query, date and decisions and export them. Such records are user-controlled and distinct from a claim of completeness.
- When I use an agent, I can see its status and existing read-only capabilities, including what is and is not accessible. Nothing automatically sends successful extracts to a model.

Design judgment: retain Fumadocs for bundled Help initially; prototype a native application shell for Sources and Notebook, with one navigation system and one QMD search. Measure it against the existing implementation before removing Fumadocs from those views. This avoids an all-at-once rewrite, while explicitly testing whether replacing it resolves navigation and rendering friction. Moving entirely to a static renderer/IPC instead of Next is a larger alternative, not yet supported by measurements; prototype only after P2 and compare hot/cold performance, packaging, safety and migration costs.

## Ordered tasks

- [ ] **P1 — Stabilize immediate interactions.** No prerequisites. Ship bounded note reads and search loading/error/ranking fixes; preserve note ordering and exact data. Test meaningful note batches and Electron search success, error, stale responses and keyboard navigation. Record before/after observations and limitations.
- [ ] **P2 — Profile realistic workloads.** Depends on P1. Generate disposable synthetic libraries at small, medium and large sizes; measure startup, initial navigation, source and note opening, typing/search, note save, import and index refresh, with CPU, memory, result latency and UI responsiveness. Include cold and warm runs and platform/runtime versions. Define budgets from measured baselines and actual hardware, not guesses; record traces without private content.
- [ ] **P3 — Decouple search and indexing.** Depends on P2. Design an index state machine with coalescing, explicit stale/building/failed states, safe retries and a post-write dirty-generation check so concurrent writes cannot be lost. Avoid repeated QMD startup and full scans where proven useful; preserve external file edits and recovery. Test rapid queries, interrupted rebuilds, writes during rebuild, unavailable QMD and stale results; compare P2 metrics.
- [ ] **P4 — Clarify search and navigation.** Depends on P2–P3. Prototype one obvious library-wide QMD search with explicit Papers/Notes/Help scopes and optional within-page find. Make loading, zero results, failures, and indexing distinct; preserve keyboard, base paths and deep links. Compare against Fumadocs searches with real job tasks, and test stale responses and non-identical backend matches.
- [ ] **P5 — Profile and optimize reading.** Depends on P2. Remove unnecessary full-library reads, index backlinks or annotations by source/page where measured, and consider incremental page rendering for long studies. Preserve selection, exact offsets, page anchors and stale-hash warnings. Evaluate a verified immutable snapshot before any PDF range/streaming change; never weaken byte verification. Validate on large synthetic inputs and real public fixtures.
- [ ] **P6 — Make long work legible.** Depends on P2. Show backend startup promptly and truthful per-file import/index progress, cancellation semantics and recoverable failures. Any parallel import must keep deterministic manifest commits and gate before layout/copy/index. Test refused, scan, failure, interruption and unchanged batches with synthetic input.
- [ ] **P7 — Prototype workspace without forced flow.** Depends on P4–P6. Prototype Sources/Notebook with an application-owned shell while retaining Help in Fumadocs; include optional grouping and return-to-context affordances. Compare task completion, accessibility and measurements against the current UI; adopt only if better. Do not introduce required projects or rewrite data.
- [ ] **P8 — Optional traceability and agent clarity.** Depends on P7. Prototype user-controlled search history and evidence links with clear provenance and optional export; show existing MCP capabilities and disclosure limits. No new model calls, extraction, automated review or external writes. Test deletion/recovery, sensitive-path handling, compatibility and offline operation.
- [ ] **P9 — Migration and release evidence.** Depends on P1–P8. Test existing libraries, quotes and hashes, deep links, disabled/offline MCP, packaged desktop and rollback on supported platforms. Update handbook, architecture and feature review; document known limitations and preserve all user data. Compare p50/p95 and memory with P2 and perform human usability review.

## Risks

Qualitative ratings, not measured probabilities:

| Risk | Likelihood | Impact | Mitigation | Remaining uncertainty |
| --- | --- | --- | --- | --- |
| Async indexing misses a concurrent write and returns stale evidence | Medium | High | P3 generation checks, tests and visible freshness | External editors and crashes need platform testing. |
| UI replacement breaks exact quotes, deep links or accessibility | Medium | High | P5/P7/P9 contract tests and staged comparison | Long PDFs and assistive technology need human testing. |
| Agent features expose extracts or patient data | Medium | High | Preserve gate and model restrictions; P8 only clarifies current contract | Any expanded disclosure needs a separate policy decision. |
| A responsive demo hides poor scaling or degraded startup | Medium | Medium | P2 representative workloads and measured p95; P9 compare | User hardware and library sizes vary. |
| Fumadocs removal replaces accessible features with regressions | Medium | Medium | P7 prototype and compare before adoption | Navigation/theme/search behavior needs verification. |

## Decisions and rollout

Validate the proposed workspace with actual researchers and their tasks; do not assume the systematic-review literature represents all personal research. Decide whether optional grouping/history is useful after P7. Any change to permitted model use requires an explicit separate policy decision, not a design assumption. Roll out the new shell and indexing path behind reversible switches until compatibility checks pass; keep original files as the recovery source and never auto-delete them.
