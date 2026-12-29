# PDF conversion results

The expanded run used PyMuPDF 2.3, Poppler 26.11.0 and Python 3.12. All 16 published PDFs converted, covering 303 pages. Repeating the import left all 16 Markdown files byte-for-byte unchanged. The run verified 161 PNG signatures and counted 76 table regions.

## What changed

The historical text-layer check covered six pages. Running it on every page before filtering found 36 fragments that the importer would have dropped. A single unsupported token could remove a whole paragraph.

| Paper | Fragments dropped before | After |
| --- | ---: | ---: |
| HPT setpoint | 1 | 0 |
| IFAC thyroid | 11 | 0 |
| ATA 2004 | 8 | 0 |
| ATA 2013 | 1 | 0 |
| SciELO guidelines | 13 | 0 |
| PLOS subclinical review | 2 | 0 |
| Other ten papers | 0 | 0 |
| **Total** | **36** | **0** |

Layout boxes can bring two lines together even when Poppler puts other words between them. In that case the assembler now keeps both original tokens. It joins a line-ending hyphen only for adjacent source words with a plausible lowercase continuation. It also leaves URL paths split and handles escaped vertical bars inside table cells. Each page builds its word set once.

Zero drops means the verifier retained all rendered fragments. It cannot prove that every source word was assigned to a region, that every table cell is correct or that every column reads in order.

## Original checks

Ten of the twelve checks pass, including column order, table cells, affiliation placement, the PLOS sentences, a page-specific Frontiers quote, the MDPI figure, the HPT title, exact quote matching and text-layer membership. Two historical misses remain visible.

- **Row 3, ATA 2013.** An editor also wrote the commentary. Removing the byline to satisfy a masthead check would remove published text.
- **Row 9, IFAC.** The abstract label and a later word share a Markdown line after wrapped prose is joined. The test also checks the opening word order to detect interleaved columns.

The earlier Docling comparison covered eight PDFs. It placed a Frontiers passage on the wrong page and failed the original text-layer check on 13 fragments. This run used PyMuPDF only.

## Reproduce

```sh
npm run test:corpus
npm run test:corpus -- --extended
```

The first command uses ten bundled PDFs (190 pages). The extended run adds 113 pages from three PLOS papers and three Frontiers reviews. [The manifest](../examples/corpus.json) records publisher URLs, SHA-256 hashes and expected page counts. New downloads stay in the ignored `library/corpus/` directory.

The runner calls the normal gated importer in a temporary directory, checks the pre-filter output against each page, compares it with the written Markdown, checks image files, repeats each import and removes the test directory. When QMD is available, it also builds a temporary lexical index and checks that a representative search finds the homeostasis article; otherwise it reports that search as skipped. It never runs repair or updates the live search index.

## Added homeostasis fixture

Hoermann R, Midgley JEM, Larisch R, Dietrich JWC. “Advances in applied homeostatic modelling of the relationship between thyrotropin and free thyroxine.” *PLOS ONE* 12(11): e0187232 (2017), [article and publisher license notice](https://doi.org/10.1371/journal.pone.0187232). © 2017 Hoermann et al.; [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The 15-page publisher PDF is unchanged; source and SHA-256 are recorded in the manifest. The cached file's original retrieval date is unknown; the publisher source and license were checked on 2026-12-28. Its multiple plotted figures exercise image extraction and figure-caption page association. The fixture passed the normal gate in a temporary library before it was copied into the corpus.

The [rights review](fixture-rights.md) identifies unresolved redistribution permissions for some older bundled PDFs, including two ATA issues with all-rights-reserved notices. Their presence in this repository is not evidence that redistribution rights have been verified. The added checks validate a specific exact caption quote, its page, and the presence and dimensions of its figure; they do not establish image content or comprehensive reading-order and table fidelity.
