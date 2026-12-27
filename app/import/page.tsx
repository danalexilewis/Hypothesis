import { ImportForms } from '@/components/import-forms'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ImportPage() {
  const inbox = Boolean(process.env.HYPOTHESIS_INBOX)
  const receipts = await hypothesisClient().receipts({})
  const list = receipts.isOk() ? receipts.value.receipts : []

  return (
    <main className="hypothesis-main">
      <h1>Import</h1>
      <p className="hypothesis-meta">
        {inbox ? 'Choose Library → Open Papers Folder and put published PDFs there. Keep them there so you can open the originals. ' : ''}
        Patient records are prohibited. The import checks each file and holds scans for review.
      </p>
      <ImportForms inbox={inbox} canRepair={Boolean(process.env.XAI_API_KEY)} />
      <h2>Receipts</h2>
      {list.length === 0 ? <p>No imports yet.</p> : null}
      {list.map((receipt, index) => (
        <article className="hit" key={`${receipt.at}-${receipt.pdfPath}-${index}`}>
          <h3>
            {receipt.decision} · {receipt.title ?? receipt.pdfPath}
          </h3>
          <p>{receipt.detail}</p>
          <p className="hypothesis-meta">
            {receipt.at}
            {receipt.pages != null ? ` · ${receipt.pages} pages` : ''}
            {receipt.id ? ` · ${receipt.id}` : ''}
          </p>
          <p className="hypothesis-meta">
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
