import { serve } from '@eddy-works/never-rest/server'
import { createDispatcher, createLocalClient } from '@eddy-works/never-rest/local'
import { contract, readContract } from './contract'
import { lewisRoot } from './core/paths'
import { createHandlers } from './handlers'

export function lewisApi(root = lewisRoot()) {
  return serve(contract, createHandlers(root), { origin: 'lewis', disclosure: 'internal' })
}

export function lewisClient(root = lewisRoot()) {
  return createLocalClient(contract, createHandlers(root), { origin: 'lewis', disclosure: 'full' })
}

export function lewisReadDispatcher(root = lewisRoot()) {
  return createDispatcher(readContract, createHandlers(root), { origin: 'lewis-mcp', disclosure: 'public' })
}
