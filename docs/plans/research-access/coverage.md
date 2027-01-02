# Stage 4C repository coverage

2 January 2027 · [Research access plan](../research-access.md)

**Four university deposits were reachable. One qualified for direct preview from the original OpenAlex location without a redirect.** The other three illustrate a missing PDF field, an access flag and an old URL. The exact CORE search added two work pages and zero directly previewable university PDFs. This sample cannot establish the incremental coverage of a live CORE connection across all Stage 4A sources.

## Fixed bibliography

The sample deliberately uses software engineering papers with publicly indexed CORE copies from UK repositories. Keep these four DOIs fixed for subsequent comparisons. Count one copy per DOI and institutional deposit. A mirror, a different URL for the same file and a cached copy do not increase that count.

| Work and DOI | Public CORE evidence | University record and tested file | OpenAlex location at lookup |
|---|---|---|---|
| Barr et al., [The Oracle Problem in Software Testing](https://doi.org/10.1109/TSE.2014.2372785) | [UCL copy](https://files01.core.ac.uk/download/79496445.pdf#page=1) | [UCL 1471263](https://discovery.ucl.ac.uk/id/eprint/1471263/) returned HTTP 403. [PDF](https://discovery.ucl.ac.uk/id/eprint/1471263/1/06963470.pdf) returned 200. | [W2041713059](https://api.openalex.org/works/doi:10.1109/TSE.2014.2372785) lists the UCL page with `is_oa=false` and no UCL PDF. |
| Hall et al., [Effectively Incorporating Expert Knowledge in Automated Software Remodularisation](https://doi.org/10.1109/TSE.2017.2786222) | [White Rose copy](https://files01.core.ac.uk/download/pdf/151177764.pdf#page=1) | [White Rose 127643](https://eprints.whiterose.ac.uk/id/eprint/127643/) · [PDF](https://eprints.whiterose.ac.uk/id/eprint/127643/1/08259332.pdf) | [W2782584566](https://api.openalex.org/works/doi:10.1109/TSE.2017.2786222) lists a [legacy PDF URL](https://eprints.whiterose.ac.uk/127643/1/08259332.pdf) with `is_oa=false`. The location is excluded before retrieval. |
| McCurdy et al., [mrstudyr](https://doi.org/10.1109/ICSME.2016.92) | [White Rose copy](https://files01.core.ac.uk/download/pdf/46564728.pdf#page=1) | [White Rose 104206](https://eprints.whiterose.ac.uk/id/eprint/104206/) · [PDF](https://eprints.whiterose.ac.uk/id/eprint/104206/1/c44.pdf) | [W2521787266](https://api.openalex.org/works/doi:10.1109/ICSME.2016.92) marks the [legacy PDF URL](https://eprints.whiterose.ac.uk/104206/1/c44.pdf) open. The original request returns HTTP 301, which Stage 4A rejects. |
| Ramsin and Paige, [Iterative criteria-based approach to engineering the requirements of software development methodologies](https://doi.org/10.1049/iet-sen.2009.0032) | [White Rose copy](https://files01.core.ac.uk/download/pdf/49718.pdf#page=1) | [White Rose 10815](https://eprints.whiterose.ac.uk/id/eprint/10815/) · [PDF](https://eprints.whiterose.ac.uk/id/eprint/10815/1/SEN-2009-0032-RamsinPaige-ReqElicitation-ver10.pdf) | [W2071693620](https://api.openalex.org/works/doi:10.1049/iet-sen.2009.0032) marks the canonical PDF open. Direct HTTP 200. |

## CORE exact DOI lookup

The public [CORE works search](https://api.core.ac.uk/v3/search/works?q=doi%3A%2210.1109%2Ftse.2017.2786222%22&limit=3&exclude=fullText%2Cabstract) used each lowercase DOI in `doi:"…"`, with `limit=3` and `exclude=fullText,abstract`. All four searches responded. None returned an external file URL. The app requests at most two records and excludes references as well. It offers a CORE work page for a single exact result and leaves multiple works unresolved. A numeric CORE download identifier also enables a link to the corresponding CORE reader.

| Work | Exact results | Outcome |
|---|---|---|
| Barr | 0 | No match. The indexed UCL copy above illustrates why an ordinary web search can differ. |
| Hall | 1 · [8420741](https://core.ac.uk/works/8420741) | External record and reader. CORE file 151177764 corresponds to the White Rose deposit. |
| McCurdy | 2 · [266904382](https://core.ac.uk/works/266904382) and [8435230](https://core.ac.uk/works/8435230) | Ambiguous. The first had no full text and the second listed CORE file 46564728. Neither was selected. |
| Ramsin and Paige | 1 · [233940](https://core.ac.uk/works/233940) | External record and reader. CORE file 49718 corresponds to the existing White Rose deposit. |

The two external pages are handoffs. Their availability in a researcher's browser remains unverified. No CORE file download was attempted through the adapter.

## How to interpret the counts

- **Discovery.** All four unauthenticated OpenAlex DOI requests returned matching identifiers. Inspect `locations` and `has_content` separately. Two university rows passed the Stage 4A open-access filter. OpenAlex also advertised cached PDFs for Barr, Hall and Ramsin. No metered content requests were made.
- **Retrieval.** Individual HTTPS checks returned HTTP 200 and `application/pdf` at all four final file URLs. Both legacy White Rose URLs returned HTTP 301 to paths containing `/id/eprint/`. Only McCurdy would reach that redirect through the original open-access filter. Stage 4C normalizes the White Rose path before requesting it, bringing the eligible direct links from one to two without following redirects. No final PDF request failed. These checks measure transport only. No paper was imported, screened or indexed.
- **Identity.** The linked CORE search results identify the repository copies by their front matter. The [Barr output metadata](https://api.core.ac.uk/v3/outputs/79496445) had an empty DOI despite the printed identifier. Treat that output alone as unconfirmed. A public mirror does not establish an exact DOI API match, an additional edition or permission to redistribute.
- **Limits.** The [Unpaywall API](https://unpaywall.org/products/api) requires a contact email. No email or account credentials were used. Unpaywall, PMC and paid content retrieval are unmeasured here. Record an unavailable provider separately from a successful search with zero results. For a provider comparison, repeat each DOI with the researcher's selected connections and compare the canonical deposits that actually pass the same preview checks.
