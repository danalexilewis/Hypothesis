# Stage 4 · Find full text with your own accounts

2 January 2027 · Stages 4A–4D implemented locally · [Interactive storyboard](research-access/walkthrough.html) · [Six frames](research-access/storyboard.png)

## LiveShip research example

The [walkthrough](research-access/walkthrough.html) starts with a decision a researcher could act on. Should LiveShip block edits that introduce errors, or rely on the same procedure written in a prompt? Each screen names the current question or paper, shows the evidence and offers one next action. Provider settings stay outside the reading sequence.

- [Agentless, page 4](https://arxiv.org/pdf/2407.01489#page=4) introduces a contrasting interface. [Reference 101](https://arxiv.org/pdf/2407.01489#page=25) identifies the SWE-agent paper by arXiv ID. [Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988) addresses the narrower question of repository instructions.
- [SWE-agent, pages 6–7](https://arxiv.org/pdf/2405.15793#page=7) reports a 3 percentage point drop when linting is removed. The proposed LiveShip experiment compares written instructions with automatic enforcement. It has no results yet.
- This is a reading concept based on real papers, not an automatic evidence summary. The example library is simulated. The arXiv-only citation requires a manual download and local import today. Automatic matching of non-DOI references remains future work.

## Stage 4D verification

**Settings → Research sources → Library website** saves a public HTTPS homepage for the current profile. **Missing → Find article → Open university library** opens it in the system browser. The researcher searches and signs in there, then returns to choose a local PDF. Hypothesis never receives campus credentials or submits loan requests.

**Retry later** adds a missing work once per library. **Graph → References → Retry list** shows pending citations. Search results and paper views narrow the list to their scope and link back to the full list. **Review later** stays independent and question-specific.

The [desktop test](../../tools/desktop/research-access-smoke.mts) uses a disposable profile, intercepts the external browser launch, verifies persistence through restart and reload, then approves a synthetic paper through the local PDF picker. It checks that the pending entry disappears and the Later review remains. No real university login or download is simulated beyond the browser handoff and file selection.

## Stage 4C verification

The primary DOI lookup checks CORE alongside the displayed sources, without a key, login or Settings entry. A unique match provides a CORE record and, when available, a reader link. Only the researcher can open those links. Multiple records remain unresolved. The [four-paper comparison](research-access/coverage.md) found two single matches, one ambiguous response and one miss. CORE added no direct university file to this sample. The development build includes these links at the researcher's request. Contact CORE at v1 as recorded in the [README](../../README.md).

Direct desktop preview now recognizes deposit files at UCL, Kent and Reading and normalizes legacy White Rose paths. The repository allowlist is shared by desktop retrieval and provenance checks.

## Stage 4B verification

Public Crossref search is available from **Needs matching → Find DOI** for entries without conflicting identifiers. The researcher edits the search fields and confirms a candidate. A DOI identifies a work but does not guarantee access to the cited edition. The LiveShip example can use the title to search for a published DOI. If the citation is specifically to an arXiv version, leave the entry unresolved unless the version matches.

On 2 January 2027, a live public title search for SWE-agent with Yang and 2024 returned [the NeurIPS proceedings paper](https://doi.org/10.52202/079017-1601) first. [The original bibliography](https://arxiv.org/pdf/2407.01489#page=25) points to an arXiv preprint. The comparison flags a cited preprint even when the candidate record has no version warning.

The production research smoke test simulates similar results, a preprint, zero matches, a narrow screen, confirmation and undo after reload. Graph tests cover cache recovery, stale entries and merging a DOI with an existing work.

## Stage 4A verification

The [desktop test](../../tools/desktop/research-access-smoke.mts) saved two synthetic connections in a disposable profile, looked up two papers, relaunched Electron and queried a third paper without re-entry. It exercised university PDF preview, cancellation, approval, QMD passage search, unchecked review and disconnect. Provider responses were intercepted. No live credentials or quotas were used. Run `npm run test:research-access` on a desktop with protected OS storage. The separate research smoke test covers the ten-paper, 27-mention fixture and PMC.

At 4A, direct desktop retrieval supported selected White Rose Research Online PDF paths and the OpenAlex content API. Other sources use external landing pages. The saved-source search and the existing PubMed / Europe PMC action are separate so the researcher chooses the recipients. Reported allowance balances and a combined ranking with PMC remain open.

## Context

[Stage 3](research-discovery.md) finds a missing citation, then keeps a private check for the active question. [Find article](../../components/find-reference.tsx) sends a DOI or PMID to PubMed and Europe PMC after confirmation. [Public PDF retrieval](../../src/core/remote-pdf.ts) currently targets PMC. A paywalled publisher page can still have an open university manuscript. The gap is finding and comparing those copies while keeping one work and all its citation locations.

The researcher wants to create and manage their own provider accounts. Each desktop installation connects directly. No Hypothesis account, hosted service, shared app key, quota pool, telemetry or cloud credential sync. Existing local processes stay. Assume one researcher per OS profile. Researchers sharing a computer use separate OS profiles.

## Constraints

- Preserve [library rules](../../AGENTS.md), [import and review boundaries](../../ARCHITECTURE.md) and the [current approval route](../../app/api/remote-pdf/route.ts). No patient data, model calls, automatic imports or new MCP writes. No external requests on local search, opening a reference, startup or graph rebuild.
- The researcher registers and verifies on each provider’s own site. No password collection. Put all API keys, contact emails, provider preferences and university library links under **Settings → Research sources**. Test and save once per device. Reuse saved connections for every subsequent lookup across papers, questions, library changes and restarts until replaced, disconnected or revoked. An expired or revoked key needs attention in Settings. A timeout or quota limit keeps the saved connection intact. Forgetting removes local access. Explain how to revoke at the provider. Never move unused capacity between people or silently switch to paid requests. Provider limits may also apply by IP.
- Desktop only for keyed calls. Keep credentials out of Next pages and routes, browser storage, logs, errors, links, library files, exports, shared notes, QMD and scheduled jobs. No general-purpose fetch or secret-reading bridge. Network and MCP clients cannot spend a desktop account’s quota. Keep existing unkeyed workflows available.
- Before lookup show exactly which providers will receive which identifier and contact information. For references without identifiers offer editable title, author and year only after explicit selection. Never send the question, notes, library or citation context. Open university sign-in in the system browser. Never reuse its cookies.
- Show source, version, licence when known and access conditions separately. An open link does not grant sharing rights. Treat preprints as separate candidates requiring confirmation. Never replace a reviewed version silently.

### Provider decisions

Official guidance consulted 2 January 2027. Recheck terms and available endpoints before enabling each adapter.

| Source | Researcher setup | Purpose and limits |
|---|---|---|
| [Unpaywall](https://unpaywall.org/products/api) | Contact email, no key | First DOI lookup. Compare [all locations](https://unpaywall.org/data-format) including universities, PDF vs landing page, version and licence. Email travels with requests. |
| [OpenAlex](https://help.openalex.org/api/authentication/) | Optional personal key created on provider site | Explicitly supports each person’s own requests. The key also signs them in. Protect it as a password. [Cached PDF downloads](https://help.openalex.org/access/fulltext/) are metered. Separate metadata lookup from download consent. |
| [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/) | Public metadata lookup without saved credentials | Suggest DOI candidates from incomplete entries. Require confirmation before attaching. No full-text promise. |
| [PMC](https://pmc.ncbi.nlm.nih.gov/tools/openftlist/) and Europe PMC | Existing access | Retain the current supported public retrieval route and PMID search. |
| [CORE](https://api.core.ac.uk/docs/v3) | Public exact DOI lookup, no account | Link to the matching work and reader. Respect quota hints. Confirm discovery licensing with CORE at v1 under [its terms](https://core.ac.uk/terms). |
| [University repositories](https://www.auckland.ac.nz/en/research/research-resources/publishing-communication-profiles/publishing/research-space.html) and [library requests](https://www.auckland.ac.nz/en/library/use-our-collections/interlibrary-loans.html) | No login for public copies. Optional library link for subscribers | Prefer aggregated locations over campus-specific crawlers. Hand off restricted access and interloan to the researcher. Offer local PDF preview on return. |

### Set up once, search repeatedly

1. In Settings, choose a provider, open its registration page if needed, enter the required details and choose **Test and save**. Keep the old working configuration until the new one succeeds. Show a masked saved status and actions to replace or disconnect.
2. On later launches restore saved provider preferences without network requests. Unlock protected storage on demand. If locked, preserve the encrypted record and offer recovery in Settings. If secure storage is unavailable, disable saving and keep public sources usable. Never fall back to temporary or plaintext keys.
3. **Find full text** shows the identifier, destinations and contact data types. **Search** uses enabled connections directly. Never present credential fields, account creation, storage choices or setup prompts in a paper. Allow an optional link to Settings for repairs, preserving the citation and question on return. University website authentication remains under university control.
4. Disconnect deletes the saved credential and clears cached authorization for that provider. Verify that restarting does not restore it. Existing papers and reviews remain available.

## Outcomes

**First release, 4A.** From ten citing papers and 27 mentions, find a university copy by DOI, compare versions, preview one supported PDF and approve it. The paper becomes searchable in QMD, stays unchecked and retains the original question and all 27 jumps. A researcher can do this with only a contact email. A second researcher can use their own OpenAlex allowance independently.

**4B–4D.** Resolve incomplete citations, expand repository coverage and recover gracefully from exhausted quotas, embargoes and absent copies. A private retry list works without a background service. Broader citation discovery and automatic polling are outside Stage 4.

## Outputs

Proposed interfaces and paths for implementation. No existing record migration is required for 4A.

| Boundary | Producer → consumer | Contract and evidence |
|---|---|---|
| 4A · Settings → Research sources | [Settings](../../app/settings/page.tsx) and [preload](../../tools/desktop/preload.cjs) → [Electron main](../../tools/desktop/main.cjs) | Typed connect, test, forget and status operations. Accept credentials only through a dedicated local Settings form. Store encrypted values by provider in the desktop profile. Return only provider, state, optional remaining allowance and reset time when reported. Test with a fixed public record and disclose cost. |
| 4A · Copy lookup | [Find article](../../components/find-reference.tsx) → desktop provider adapters under proposed tools/desktop/research/ | Accept selected providers and a validated DOI or PMID. Return grouped candidates with opaque selection ID, work ID, host, version, licence, format, access, source attribution and provider-specific errors. Keep raw download URLs and tokens in memory with expiry. |
| 4A · Approval | Selected copy → [remote preview](../../components/remote-paper.tsx) → [approved import](../../src/core/approved-import.ts) | Pass selected bytes and screened provenance through a private local handoff to the existing gate. Bind approval to the previewed bytes and work. Store only safe canonical provenance, retrieved date, version and known licence as optional citation fields. Test old readers and export allowlists. |
| 4B–D · Recovery | [Matching](../../components/reference-match.tsx), graph and Settings → researcher | Confirm bibliographic candidates, open campus resolver, or retry later. Private library/reference-access.json v1 holds work ID and saved date only. Keep review Later independent. No duplicate queue entries. |

## Delivery and verification

- [x] T1 · 4A · No prerequisites. Record provider permissions, sample responses and supported download hosts. Build fictional fixtures for one DOI with a publisher record, duplicate locations, university manuscript, preprint and ambiguous match. Confirm terms per provider. Unsupported locations open as labelled landing pages only.
- [x] T2 · 4A · After T1. Add Settings and trusted desktop operations. Validate calling window and origin. Use [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) with encrypted records in private OS profile storage. Disable credential saving if protection is unavailable, including Linux basic_text. No temporary credential mode. Test two isolated profiles, locked store, restart, replacement, forget, invalid key, and denied non-desktop callers. Inspect logs and exports with synthetic markers.
- [x] T3 · 4A · After T2. Add direct Unpaywall and optional OpenAlex lookups beside PMC. Send only selected fields. Preserve results from successful providers on timeout, invalid credentials or rate limit. Honor retry hints. Never infer remaining budget. Test saving once, searching two different papers, quitting the desktop process, relaunching and searching a third without re-entry. Confirm zero startup requests and no credential prompts. Test no-key route, no background calls, cancellation and isolation of requests by profile.
- [x] T4 · 4A · After T3. Group by confirmed identity, retain multiple locations, flag conflicting IDs. Prefer accessible published version, then accepted manuscript, then clearly labelled preprint. Handle unknown versions and HTML-only links. Test keyboard selection, mobile width and no download before selection.
- [x] T5 · 4A · After T4. Implement selected PDF preview for supported hosts. Validate HTTPS destinations and redirects, enforce byte and time limits, never forward credentials across hosts. Reject changed bytes, expired selections and refused files before storage. Test duplicate import, failed QMD update and retry. Extend [research smoke](../../tools/desktop/research-smoke.mts) to verify full-text search, unchanged review, ten papers and 27 locations. Ship this slice independently.
- [x] T6 · 4B · After T5. Add opt-in Crossref matching and reversible confirmation for entries lacking IDs. Show title, authors, year and venue side by side. Test similar titles, retraction or version warnings when supplied, no match and undo. Existing evidence must remain intact.
- [x] T7 · 4C · Compare a fixed public bibliography, report ambiguous matches and failed downloads separately, include CORE in public DOI checks and expand direct university retrieval. See the scope change and measured limits above.
- [x] T8 · 4D · After T5. Add optional university library link and local retry list. Verify a researcher can return from sign-in, choose a local PDF, approve it and clear the pending item without changing review status. No automated requests or loan submissions.
- [ ] T9 · Each release after its tasks. Update the handbook and architecture. Run npm test, npm run build, npm run test:research, npm run test:reader and npm run test:critical-path with disposable profiles and simulated providers. Verify old libraries, read-only MCP and secret-free exports. Disable any provider independently on failure. Preserve imported sources, citations and reviews.

## Risks

| Risk | Likelihood / impact | Mitigation | Remaining concern |
|---|---|---|---|
| Personal key exposed on shared device | Medium / high | T2 protected storage, local-only calls and forget | Shared OS profile still shares access |
| Provider throttles or charges an account | Medium / high | T1–3 show metering, stop on limit, allow alternate source | Some providers report no spend data |
| Wrong version inherited a check | Medium / high | T4–6 explicit version choice and digest checks | Repository metadata may be inaccurate |
| Campus links break or restrict retrieval | High / medium | T5, T7–8 external handoff and retry | Access depends on affiliation |

**Open decisions.** T1 determines which repository hosts support direct downloads. CORE licensing remains a v1 follow-up. T8 uses a user-configured homepage. Institution-specific resolver templates remain outside this release. None blocks account-free PMC access.
