# Finding the next paper in Hypothesis

2 January 2027 · Proposed delivery plan

[Try the six scenes](research-discovery/walkthrough.html) · [See the storyboard](research-discovery/storyboard.png) · [Frame manifest](research-discovery/manifest.json)

**“Ten papers in my library cite this study. Where did they cite it, and have I checked it?”** A researcher should be able to answer that question while searching, follow the reference, then return to the same set of results.

## Context

The [architecture](../../ARCHITECTURE.md) describes separate discovery and local search paths. [Saved searches](../../components/search-manager.tsx) collect PubMed, Europe PMC and feed findings. [Discovery review](../../src/core/discoveries.ts) groups by URL and orders primarily by deferral and recency. [Library search](../../app/page.tsx) asks for 20 QMD hits, then [filters that page](../../components/library.tsx). A matching paper below those 20 can disappear even when Papers is selected. [Cite](../../src/services/qmd.service.ts) already restricts QMD to references before ranking.

[PDF assembly](../../src/core/document.ts) scans the body for [distinct DOI strings](../../src/core/frontmatter.ts). The [graph](../../src/core/store.ts) stores links and the [graph page](../../app/graph/page.tsx) counts neighbours. In an isolated test, ten synthetic PDFs shared one DOI. Importing the target produced eleven links because its own DOI also matched. The test established the counting problem. The storyboard’s 27 mentions are a proposed fixture.

**Implemented question scope.** The normalized Library query identifies the question. A direct visit to the citation graph has its own library-wide scope. No new project setup is required. The fictional alpine ecology example uses a fixed query throughout. Only the proposed app would perform searches and imports.

## Constraints

Follow [library rules](../../AGENTS.md) and the [import workflow](../../ARCHITECTURE.md#import). Preserve approved bytes and exact extracted text. Keep derived data separate. Never save or index patient data or refused content. Retain full screening, approval and byte verification for every incoming PDF. Keep MCP read-only and private review decisions local. No model calls for search, extraction or ranking. Use QMD keyword search.

Local search stays offline. Only send terms the researcher explicitly chooses for an external search or saved schedule. Show provider and terms before the first request. Never send notes, source passages or the library graph. Use existing provider and PDF retrieval restrictions. External metadata stays outside QMD until an approved source exists.

## Outcomes

1. **First delivery, scenes 1–4 without the missing-reference panel.** Search locally, look for more papers using the same editable terms, inspect why a result matched, approve one paper and find its exact passage from the original search. Back restores query, scope and scroll. An empty library can start at discovery.
2. **Second delivery, scenes 4–5.** Surface missing works cited by the papers in view. Show who cites each one and open its bibliography entry. Add exact in-text jumps only where the marker can be resolved.
3. **Third delivery, scenes 5–6.** Obtain the missing work, search it, record a check for this question and continue through its references. Reopening the app preserves the decision and the citation trail.

## Outputs

All new interfaces below are proposals. Keep existing CLI, MCP, saved searches and note citations compatible.

| Delivery | Researcher experience | Producer → consumer and acceptance |
| --- | --- | --- |
| 1 | Library and New research share the query. Each result explains its match. | Extend the local search service and [contract](../../src/contract.ts) with optional collection and bounded result window. Omitted scope retains mixed search. Library uses ranked hits with source, passage, locator and index health. Preserve existing callers and test the first excluded paper. |
| 1 | Preview, approve, see indexing progress, return to the result. | Reuse watch providers for an explicit one-off lookup. Return provider IDs, title, authors, date, abstract when available, URL and match fields to discovery review. Save a schedule only on request. Carry verified identifiers through approval. |
| 2 | Missing references beside results and on the graph page. | Proposed local derived file under library, version 1. Work holds stable ID, DOI or PMID aliases, bibliographic evidence and linked source IDs. Reference holds citing source digest, local entry ID, target work ID, match status and bibliography span. Each mention holds entry ID, page or section, UTF-16 start, length and text digest. Rebuild from approved sources. Preserve existing graph links and note destinations. |
| 3 | Unchecked, Later and Checked filters alongside library availability. | Private review file `library/reference-reviews.json`, version 1. Key by stable question ID and work ID. Store state, timestamp and checked source digest separately from derived graph data. Default to unchecked. A different version prompts rechecking. Verify persistence after a rebuild and undo. |

### How results earn their place

- **Library** keeps QMD order. Restrict to Papers before ranking. Verify the displayed passage against the source and open the same occurrence. For title-only matches show the title without claiming a passage. If QMD is offline, label title-only results and offer retry.
- **New research** shows which title or abstract terms matched. Start with title phrase, then term coverage, then recency. Combine exact DOI or PMID matches across providers and keep source links. Mark known papers. Keep ambiguous versions separate. Show missing abstracts and partial provider failures explicitly.
- **Missing references** ranks by distinct citing works among the matching papers, then distinct library-wide citing works. Label the scope and any result limit. A paper cited by 3 of 5 relevant papers can outrank one cited by 20 unrelated papers. Offer a library-wide view. Frequency explains discovery, not scientific quality.

### What counts as a citation

A bibliography entry links a citing work to a target once. Multiple editions or copies with confirmed shared identity contribute once. An in-text marker links to that entry at one location. Exclude the paper’s own identifier, bibliography text, running headers, note links and repeated copies. For “[3, 7–9]” resolve each listed target once at that position. Show “Locations unavailable” when only bibliography evidence exists. Leave uncertain identities under “Needs matching” and let the researcher confirm or undo a match.

This distinction follows the [JATS cross-reference model](https://jats.nlm.nih.gov/publishing/tag-library/1.4/element/xref.html) (consulted 2 January 2027). PDFs may lack explicit links. Start with numbered references and unambiguous identifiers. Defer author–year inference and optional [Crossref metadata lookup](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) (consulted 2 January 2027) until local matching quality is measured.

## Delivery tasks

Stage 1 implemented locally on 2 January 2027. [Research smoke test](../../tools/desktop/research-smoke.mts) exercises the production build with fictional provider responses, Poppler, the layout tool and real QMD. Run `npm run build` then `npm run test:research`. The ten-paper fixture records 27 expected mention contexts. Before Stage 2, adding the target produced 11 raw DOI links.

In an isolated QMD sample with 20 competing notes, mixed search omitted the relevant paper from the first 20. Papers ranked it first. First and repeat calls took 101 and 100 ms for mixed search and 96 and 93 ms for Papers. These single observations include process startup without a forced cache flush. They demonstrate the ranking change and do not establish a speed improvement.

- [x] **T1 · Baseline** — No prerequisites. Build a synthetic test library using the existing PDF fixtures and import gate. Include ten citing papers with seven sets of three mentions and three sets of two, a missing target, a duplicate, an ambiguous reference and a title-only hit. Record expected source IDs and spans. Reproduce the eleventh-link error before changing extraction.
- [x] **T2 · Local retrieval** — Requires T1. Update the QMD wrapper, service, contract and Library results. Test with 20 higher-ranking notes and a matching paper, repeated phrases on different pages, an empty query and an offline index. Compare cold and warm search times and top-five relevant hits to baseline using an isolated real QMD index.
- [x] **T3 · Discovery** — Requires T2. Connect Library to the existing watch and review components. Test with provider fixtures for cross-provider duplicates, missing abstracts, failure of one provider and zero results. Verify local searches issue no external requests and one-off searches leave schedules unchanged.
- [x] **T4 · Approval and return** — Requires T3. Connect preview, approval and index status to the active query. Exercise cancellation, refusal, changed bytes, unavailable full text and a failed index update. Offer local PDF selection or retry as appropriate. Pass when approved text opens at the expected page, retry creates no duplicate and refused material never reaches disk or QMD. Deliver the first release here.
- [x] **T5 · Identity and bibliography** — Requires T1 and T4. Add a deterministic parser beside the graph builder. Separate article metadata from references, normalize identifier forms and retain raw spans. Rebuild existing approved sources without rewriting them. Check ten distinct citing works before and after importing the target. Test missing identifiers, duplicate files and conflicting metadata.
- [x] **T6 · Locations and ranking** — Requires T5. Resolve numbered markers, lists and ranges. Add the missing-reference panel and reader return links. Test all 27 jumps, bibliography-only evidence, unrelated popular works and changed source digests. Suppress stale jumps. Deliver with coverage labels.
- [x] **T7 · Review** — Requires T6. Reuse approval for Find article. Add private decisions, undo and question filters. Test restart, rebuild, second question and replacement source. Import removes the missing badge while leaving the work unchecked. Marking checked leaves all 27 locations intact.
- [x] **T8 · Release checks** — Requires T7. Run the existing test suite and desktop critical path with isolated fixtures. Verify keyboard navigation, narrow layouts, unchanged read-only consumers and no review data in exports. Document both workflows in the handbook and architecture. Validate recovery by deleting only the test library’s derived cache and rebuilding it.

### Stage 2 verification

Implemented locally on 2 January 2027. The [graph tests](../../src/core/reference-graph.test.ts) cover backfill, alias conflicts, duplicate copies, local ranking, manual decisions and invalidation. The production research smoke test follows all 27 links and checks the bibliography, stale-link warning, manual match and undo. Ten citing works remain after approval. Search shows one ranked work at a time and the whole-library References view shows twelve per page. Only numbered entries and square-bracket mentions are supported. A cross-page entry can lose its identifier and require manual matching.

### Stage 3 verification

Implemented locally on 2 January 2027. The [review tests](../../src/core/reference-reviews.test.ts) reopen decisions in a fresh process, verify that changed originals require another check, and exercise concurrent updates and undo. The production research test uses fictional provider responses with real screening, approval and QMD indexing. It follows the approved paper into its own bibliography, checks keyboard and narrow-screen navigation, and restores the filtered list after undo. Two different questions keep separate decisions through a cache rebuild. All 27 citation locations remain available.

The review key uses the normalized query. A direct visit to the graph keeps a separate library-wide list. A named research question spanning several queries remains a possible future extension.

## Risks

Qualitative estimates for planning.

| Risk | Likelihood / impact | Mitigation | Remaining concern |
| --- | --- | --- | --- |
| Own DOI or duplicate inflates counts | High / high | T1, T5 separate identity and verify counts | Papers with incomplete metadata |
| A wrong marker leads to misleading evidence | High / high | T5–6 require unambiguous spans and digest checks | Complex layouts may show fewer locations |
| Mixed rankings hide evidence | High / medium | T2 scope before ranking and measure relevance | Vocabulary differences |
| Provider outage or index failure looks like no research exists | Medium / high | T3–4 preserve partial results and retry | Full text may remain unavailable |
| Rebuilding loses review work | Medium / high | T7–8 separate durable decisions and derived files | Identity corrections need reversible mappings |

**Rollout and recovery.** Ship the search loop independently. Compare derived links against fixtures before exposing counts. Keep the existing graph available while backfilling. On failure disable the new panel and rebuild derived data from approved text. Preserve originals, decisions and manual corrections.

**Open decisions.** Validate the per-question default with researchers, including whether they want to group different searches under one named question. Decide whether to expand beyond numbered citations after T6 measures the proportion of unresolved entries. Neither decision blocks the first release.
