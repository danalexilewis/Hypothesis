import { cache } from 'react'
import { hypothesisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'
import { referenceTree } from '@/src/core/reference-tree'

export const references = cache(async () => {
  const { documents } = await loadManifest(hypothesisRoot())
  return referenceTree(documents)
})
