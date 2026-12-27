import { ImportForms } from '@/components/import-forms'
import { hypothesisClient } from '@/src/client'
import Link from 'next/link'
export const dynamic = 'force-dynamic'

export default async function ImportPage() {
  const receipts = await hypothesisClient().receipts({})
  const list = receipts.isOk() ? receipts.value.receipts : []
  const inbox = Boolean(process.env.HYPOTHESIS_INBOX)
  return (
    <main className="wrap narrow">
      <h1>Import PDFs</h1>
      <p>
        {inbox
          ? 'Choose Library → Open Papers Folder and put published PDFs there. '
          : 'Choose a published PDF or a folder of published papers. '}
        Keep the originals in place so you can open them later.
      </p>
      <p className="banner">
        Check every file before importing. Never include patient records, letters or private files. Automatic checks can
        miss sensitive details.
      </p>
      <ImportForms inbox={inbox} canRepair={Boolean(process.env.XAI_API_KEY)} />
      <h2>Import history</h2>
      {!list.length && <p>No imports yet.</p>}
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
