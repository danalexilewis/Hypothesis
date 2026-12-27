import { createFromSource } from 'fumadocs-core/search/server'
import { handbookSource } from '@/lib/source'

export const dynamic = 'force-dynamic'

const server = createFromSource(handbookSource)

export const GET = server.GET
