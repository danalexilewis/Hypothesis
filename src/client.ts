import { serve } from '@eddy-works/never-rest/server'
import { createDispatcher, createLocalClient } from '@eddy-works/never-rest/local'
import { contract, readContract } from './contract'
import { hypothesisRoot } from './core/paths'
import { createHandlers } from './handlers'

export function hypothesisApi(root = hypothesisRoot()) {
  return serve(contract, createHandlers(root), { origin: 'hypothesis', disclosure: 'internal' })
}

export function hypothesisClient(root = hypothesisRoot()) {
  return createLocalClient(contract, createHandlers(root), { origin: 'hypothesis', disclosure: 'full' })
}

export function hypothesisReadDispatcher(root = hypothesisRoot()) {
  return createDispatcher(readContract, createHandlers(root), { origin: 'hypothesis-mcp', disclosure: 'public' })
}
