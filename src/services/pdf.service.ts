import { railError } from '@eddy-works/never-rest'
import type { LocalHandlers } from '@eddy-works/never-rest/local'
import { err, ok } from 'neverthrow'
import type { contract } from '../contract'
import { ingestPath, reindex } from '../core/library'
import { loadReceipts } from '../core/store'
import { repairFailures } from '../repair'

type Actions = Pick<LocalHandlers<typeof contract, undefined>, 'ingest' | 'receipts' | 'repair'>

export function pdfService(root: string) {
  const actions: Actions = {
    ingest: async ({ body }) => {
      try {
        const receipts = await ingestPath(root, process.env.HYPOTHESIS_INBOX || body.path)
        return ok({ receipts })
      } catch (error) {
        return err(railError('ingest_failed', error instanceof Error ? error.message : String(error)))
      }
    },
    receipts: async () => ok({ receipts: await loadReceipts(root) }),
    repair: async () => {
      try {
        const receipts = await repairFailures(root, new Date().toISOString())
        if (receipts.some((receipt) => receipt.decision === 'study')) await reindex(root, 'import')
        return ok({ receipts })
      } catch (error) {
        return err(railError('repair_failed', error instanceof Error ? error.message : String(error)))
      }
    },
  }
  return { id: 'pdf:service', title: 'PDF import', actions } as const
}
