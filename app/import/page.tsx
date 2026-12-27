import { ImportForms } from '@/components/import-forms'
import { lewisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ImportPage() {
  const receipts = await lewisClient().receipts({})
  const list = receipts.isOk() ? receipts.value.receipts : []

  return (
    <main className="lewis-main">
      <h1>Import</h1>
      <p className="lewis-meta">
        Each PDF gets a receipt before anything is written. A refused file is not copied and not indexed. A scan is held for repair.
      </p>
      <ImportForms />
      <h2>Receipts</h2>
      {list.length === 0 ? <p>No imports yet.</p> : null}
      {list.map((receipt, index) => (
        <article className="hit" key={`${receipt.at}-${receipt.pdfPath}-${index}`}>
          <h3>
            {receipt.decision} · {receipt.title ?? receipt.pdfPath}
          </h3>
          <p>{receipt.detail}</p>
          <p className="lewis-meta">
            {receipt.at}
            {receipt.pages != null ? ` · ${receipt.pages} pages` : ''}
            {receipt.id ? ` · ${receipt.id}` : ''}
          </p>
          <p className="lewis-meta">
            pdftotext {receipt.toolchain.pdftotext ?? 'missing'} · pdfinfo {receipt.toolchain.pdfinfo ?? 'missing'} · qmd{' '}
            {receipt.toolchain.qmd ?? 'missing'} · {receipt.toolchain.recognizers}
          </p>
          {receipt.findings.length > 0 ? (
            <ul>
              {receipt.findings.map((finding) => (
                <li key={`${finding.rule}-${finding.detail}`}>
                  {finding.rule}: {finding.detail}
                </li>
              ))}
            </ul>
          ) : null}
        </article>
      ))}
    </main>
  )
}
