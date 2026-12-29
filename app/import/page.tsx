import { ImportForms } from '@/components/import-forms'
import { hypothesisClient } from '@/src/client'
import Link from 'next/link'
import { readDiscoveries } from '@/src/core/discoveries'
import { hypothesisRoot } from '@/src/core/paths'
export const dynamic = 'force-dynamic'

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ discovery?: string }> }) {
  const receipts = await hypothesisClient().receipts({})
  const list = receipts.isOk() ? receipts.value.receipts : []
  const inbox = Boolean(process.env.HYPOTHESIS_INBOX)
  const key = (await searchParams).discovery
  const finding = key && /^[a-f0-9]{64}$/.test(key)
    ? (await readDiscoveries(hypothesisRoot()).catch(() => ({ items: [] }))).items.find(item => item.key === key)
    : undefined
  return (
    <main className="wrap narrow imports">
      <h1>Import sources</h1>
      <p className="intro">
        {inbox
          ? 'Add papers and documents to your searchable library.'
          : 'Choose a paper or document to preview before adding it to your library.'}
      </p>
      <ImportForms inbox={inbox} canRepair={Boolean(process.env.XAI_API_KEY)} discovery={finding ? { key: finding.key, title: finding.title, url: finding.url } : undefined} />
      <h2 className="history-title">Import history</h2>
      {!list.length && <p className="meta">After import, open a paper here or search for it in the library.</p>}
      {list.map((receipt, i) => {
        const { decision, title, id, at } = receipt
        const accepted = decision === 'study' || decision === 'unchanged'
        return (
          <article className="hit" key={at + i}>
            <h3>
              {decision === 'refused'
                ? 'File refused'
                : decision === 'scan'
                  ? 'Scan held for review'
                  : decision === 'error'
                    ? 'Import failed'
                    : decision === 'study'
                      ? 'Added'
                      : 'Already in library'}
            </h3>
            {accepted && id && <Link href={'/references/' + id}>{title || id}</Link>}
            {decision === 'refused' ? (
              <p>Nothing copied or indexed. File details are hidden.</p>
            ) : (
              <>
                {decision === 'scan' && <p>Try a PDF with selectable text. This scan is outside the search index.</p>}
                <details>
                  <summary>Receipt details</summary>
                  <p>{receipt.detail}</p>
                  <small>
                    {receipt.pages != null && receipt.pages + ' pages · '}pdftotext{' '}
                    {receipt.toolchain.pdftotext ?? 'missing'} · pdfinfo {receipt.toolchain.pdfinfo ?? 'missing'} · qmd{' '}
                    {receipt.toolchain.qmd ?? 'missing'} · {receipt.toolchain.recognizers}
                  </small>
                </details>
              </>
            )}
            <small>{new Date(at).toUTCString()}</small>
          </article>
        )
      })}
    </main>
  )
}
