import type { NextRequest } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { ebayChallenge, ebayNotice } from '@/lib/marketplace/ebay/webhook'

export const dynamic = 'force-dynamic'

/** The store's eBay address: GET answers eBay's challenge, POST takes a signed notice. See lib/marketplace/ebay/webhook. */
export const GET = (request: NextRequest) => ebayChallenge(request)
export const POST = (request: NextRequest) => runWithAuditActor('ebay', () => ebayNotice(request))
