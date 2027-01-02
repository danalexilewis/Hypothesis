# Signed paper packages

2 January 2027 · Stage 1 (T3 to T7) is built and not committed. Stage 2 and the remaining early tasks are open.

Store each paper as a folder, share its Markdown and images, and let the receiver check who signed it without exchanging keys by hand.

## Lookup test

Run on 2 January 2027 against the live public APIs, with no account, key or contact email.

| Check | Result |
| --- | --- |
| Read ORCID's public test record (`0000-0002-1825-0097`) | Worked, 0.3 to 0.9 s. Each keyword records when it was added and who added it. |
| Read an invalid or unused ORCID iD | 404 |
| Read 25 records of authors named in Crossref | All returned 200 |
| Crossref lists at least one author iD | 9 of 20 real papers, 30 of 124 authors |
| Europe PMC lists at least one author iD | 16 of 20 |
| Either one | 16 of 20 (every paper Crossref covered, Europe PMC covered too) |
| Crossref marks an iD as authenticated | 5 of the 30 |
| Unknown DOI at Crossref | 404 |
| Crossref rate headers | 5 requests a second, public pool |

The 20 papers:

- 10 from the ingestion check: `10.1002/lio2.70175`, `10.1093/rap/rkaf050`, `10.1186/s40814-025-01607-7`, `10.4102/phcfm.v17i1.5043`, `10.22540/jmni-25-252`, `10.15605/jafes.040.01.03`, `10.1161/jaha.123.033572`, `10.18773/austprescr.2025.010`, `10.3390/diagnostics15040494`, `10.1016/j.aed.2025.04.004`
- 10 from the corpus: `10.1371/journal.pone.0187232`, `.0173722`, `.0296733`, `.0268070`, `10.3389/fendo.2017.00163`, `.2015.00177`, `.2022.1054983`, `10.1089/thy.2012.0205`, `10.1089/105072504323024561`, `10.1590/s0004-27302013000400003`

**What this changes:** check both Crossref and Europe PMC. Even then some authors will not be confirmed, so that is a normal result and not an error.

**Not tested:** adding a key to a real ORCID record and reading it back. That needs an account holder (T1).

## Context

- Studies are `content/references/<id>.md`, with images in `<id>/figures/`. The Markdown already links to `figures/…`.
- [Sharing](../../src/core/shared-markdown.ts) sends one Markdown file of up to 4 MiB, with no images. The [torrent receiver](../../src/core/torrent-download.ts) rejects anything with more than one file.
- A page with no text layer inside an otherwise normal PDF imports as an empty page, with no warning.
- The clinical gate reads text only.
- Publishing other people's work, including that of authors who have died, is deferred.

## Constraints

- Follow the [library rules](../../AGENTS.md). Share only when the researcher starts it. Never share the PDF. Agents and MCP cannot sign or share.
- Do not rewrite or clean up a study's text. Moving a study must leave its body bytes unchanged.
- The private key stays on the researcher's machine, encrypted with Electron `safeStorage`, outside the library folder.
- Lookups send only an ORCID iD or a DOI.
- Old single-file shares must still be receivable.
- Hypothesis is open source under [Apache 2.0](../../LICENSE). ORCID's [Public APIs terms](https://info.orcid.org/public-client-terms-of-service/) (last updated 23 October 2024, read 2 January 2027) define non-commercial as no re-use fees and no use in connection with a revenue-generating product or service. A free release fits. Apache 2.0 lets others sell a product built on the code, and they would need their own arrangement with ORCID.
- Use ORCID's anonymous API and ship no client ID or secret. Its [limits](https://info.orcid.org/ufaqs/what-are-the-api-limits/) are 12 requests a second and 25,000 reads a day per IP address. The terms forbid continuous polling, so look up only when a package is received or opened.

## Commercial use

Complying with ORCID's terms is the user's responsibility. Show this when they set up a key or first check a signature, and put it in the README:

> Author checks use ORCID's free public service, which is for non-commercial use only. If you use Hypothesis in or with a product or service that earns money, you need your own ORCID membership. See ORCID's terms.

Commercial use needs [ORCID membership](https://about.orcid.org/membership/), an annual organisation fee, and not a one-off licence. The listed 2027 fee for a small commercial organisation was US$6,155 (search summary, 2 January 2027; confirm on the page). Using a member's own API credentials in Hypothesis is not in this plan.

## Outcomes

1. **First:** every PDF study is one folder holding its Markdown, original PDF and images. No page is silently blank.
2. **Second:** an author shares a signed package. A receiver sees who signed it and whether it changed, without handling a key.

## Outputs

### Folder and package

| On the author's machine | In the torrent |
| --- | --- |
| `content/references/<id>/<id>.md` | `<id>/<id>.md` |
| `content/references/<id>/<id>.pdf` | not included |
| `content/references/<id>/README.txt`, `paper.json` | `<id>/README.txt`, `<id>/paper.json` |
| `content/references/<id>/figures/p3-1.png` | `<id>/figures/p3-1.png` |
| | `<id>/paper.sig` |

`<id>` is `<year>-<first author>-<short title>`, for example `2025-smith-regional-migratory-osteoporosis`.

### Signature (proposed)

A [DSSE envelope](https://github.com/secure-systems-lab/dsse/blob/master/envelope.md) with `payloadType` `application/vnd.hypothesis.paper+json`, signed with Ed25519 over [DSSE's pre-authentication encoding](https://github.com/secure-systems-lab/dsse/blob/master/protocol.md). The payload is the exact bytes of `paper.json`, which already holds the details and file hashes. Signing will add `signer` and `createdAt` to it:

```json
{
  "format": "hypothesis-paper/1",
  "title": "…",
  "authors": [{ "name": "…", "orcid": "…" }],
  "citation": { "doi": "…", "url": "…", "license": "cc-by-4.0" },
  "source": { "pdfSha256": "…", "pages": 14 },
  "conversion": { "method": "pymupdf-layout", "layout": "…", "poppler": "…" },
  "signer": { "orcid": "…", "name": "…", "keyid": "…", "publicKey": "…" },
  "createdAt": "…",
  "files": [{ "path": "paper.md", "bytes": 0, "sha256": "…" }]
}
```

`publicKey` lets the app check the files while offline. It does not establish who owns the key.

### Key on the ORCID record

One public keyword per key:

```
hypothesis-key ed25519 <base64 public key>
hypothesis-key-revoked ed25519 <base64 public key>
```

Accept a key only if the record holder added it themselves: `source-orcid` is their own iD and `source-client-id` is empty. This stops a connected organisation adding one. Old keys stay listed. A revoked key is never accepted, whatever the package's date, because the signer chooses `createdAt`.

### What the receiver sees

| Result | Rule |
| --- | --- |
| **Signed by an author** | Files and signature match, the key is on the record, Crossref or Europe PMC lists that iD for the DOI, and the DOI's title matches the manifest's |
| **Signed by *name*, authorship not confirmed** | As above without the author or title match |
| **Unverified** | Files and signature match the enclosed key, but no record confirms it, including while offline |
| **Refused** | A hash or signature fails, a file is missing or unlisted, or the key is revoked |

Always show the iD beside the name, linked to the record. Anyone can open an ORCID account under any name.

## Interfaces

| Boundary | Change | Affects |
| --- | --- | --- |
| Study location | New imports are `<name>/<name>.md`, and the name is the id. Older flat studies stay as they are. | Import, reader, search links, sharing, repair |
| Torrent contents | One file becomes a listed set. Proposed limits: 200 files, 4 MiB Markdown, 5 MiB per image, 64 MiB total | Seeder, receiver, direct peer transfer. Older apps cannot receive new packages. |
| Signing | Backend asks the Electron main process to sign, over the private child channel | The key never reaches the web page or the library |
| Lookups | New module for ORCID, Crossref and Europe PMC reads, fixed hosts, no redirects, size and time limits | Network access on receive |

## Tasks

### Before building

- [ ] **T1 Real ORCID record.** An account holder adds a test key as a public keyword, then reads it back. Done when the key survives unchanged and the source fields match the rule above. If the keyword field cannot hold it, try the websites field and revise this plan. No prerequisite.
- [ ] **T2 Provenance and current terms.** Find out where Europe PMC's author iDs come from, and check whether ORCID's 2026 policy update changed the terms quoted above. Done when both answers are written here. No prerequisite.

### Stage 1: folders and images

- [x] **T3 Read both layouts.** Every reader of a study path accepts `<id>/<id>.md` and `<id>.md`. Done when tests pass for each, including search links and saved highlights. No prerequisite.
- [x] **T4 Write the folder layout.** Imports create `<id>.md`, `<id>.pdf` and `figures/`. Done when a fresh import holds all three and the PDF hash matches. After T3.
- [x] **T5 Migrate.** Dropped 2 January 2027: there were no papers worth moving, so the migration code was removed. Original task: Move existing PDF studies, copy and verify each PDF, and remove only copies the app made itself. Done when body hashes and highlights are unchanged, and an interrupted run can be repeated safely. After T4.
- [x] **T6 Page images.** A page with no usable text is embedded as a full-page image, flagged in the preview and on the receipt. Done with a test PDF that mixes text and scanned pages. Applies to new imports; existing studies are not reassembled. After T4.
- [x] **T7 Titles.** Show the proposed title in the preview and reject obvious junk, since the title is signed and checked against the DOI. Done when the four bad titles from the ingestion check are caught. No prerequisite.

Stage 1 evidence, 2 January 2027:

- 345 unit tests, the 16-paper corpus and the desktop reader, critical-path, source, research and sharing tests pass.
- Folders are named from Crossref details, with `paper.json` and `README.txt` (added after the first build).
- A mixed text and scanned PDF kept page 2 as an image and warned in the preview and on the receipt.
- Of the four bad titles, three now resolve to the real title. The conference abstract has no title the layout tool can find, so it is left blank and saved as "Untitled paper" unless typed in.
- The packaged app was not rebuilt or tested.

### Stage 2: signing and sharing

- [ ] **T8 Manifest.** Build, sign and verify. Done when changing any byte, adding or removing a file, or using a wrong key is refused. After T4.
- [ ] **T9 Key setup.** Create the key, show the commercial-use warning and the line to paste, and check the record. Refuse to create one where secure storage is unavailable. After T1.
- [ ] **T10 Lookups.** Return the four results above and cache accepted keys. Recheck revocation when online. Done with recorded responses for each result, 404, timeout and rate limit. After T1, T2.
- [ ] **T11 Share and receive.** Send and accept packages over torrent and direct transfer. The author views every image and confirms before sharing. Every image link in the paper must name a listed file. The clinical and credential screen still runs. Done when two profiles exchange a package and old single-file shares still arrive as Unverified. After T6 to T10.
- [ ] **T12 Wording and docs.** Update the sharing screen, README, handbook, ARCHITECTURE and AGENTS.md, which currently describe Markdown only. After T11.

## Risks

| Risk | Likelihood | Impact | Mitigation | Remaining concern |
| --- | --- | --- | --- | --- |
| A real record cannot hold the key as planned | Low | High | T1 first | The other field may behave differently |
| Authors are often not confirmed | High: 4 of 20 papers had no iD | Medium | Two sources, and a distinct result (T10) | Even covered papers may omit this author |
| Someone opens an account in an author's name | Low | High | Require the DOI match for "Signed by an author", show the iD (T10) | Work with no DOI relies on the reader judging the iD |
| An ORCID account is taken over | Low | High | Revocation keyword (T10) | Damage until it is noticed |
| An image contains patient data | Low | High | Author reviews each image (T11) | Relies on the person looking |
| Migration loses or detaches work | Low | High | Read both layouts, verify hashes (T3, T5) | Back up the library first |
| ORCID's terms change, or someone sells a product built on Hypothesis | Low | Medium | T2, and say so in the README (T12) | A seller needs their own arrangement with ORCID |

## Open decisions

- **Custodians for authors who have died.** Deferred. `authors` and `signer` are already separate, so this can be added without a new format.

## Not in this plan

Signing notes, sharing text or Word imports as folders, and two other findings from the ingestion check: search missing ligature words, and the wrong "qmd is not installed" message.
