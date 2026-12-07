import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import {
  syncAllProductsToAmazon,
  syncProductToAmazon,
  sendAmazonSyncFailureEmail,
  validateProductForAmazon,
  dryRunAmazonSync,
  AmazonSyncInProgressError,
} from '@/lib/amazon/sync'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { parsePushScope } from '@/lib/channels/brand-approvals'
import { adminApi } from '@/lib/i18n/api-text'

// Full push pages one PUT per SKU (~3000 variants) with backoff — allow up to 5 min.
export const maxDuration = 300

function isSameOriginRequest(request: NextRequest): boolean {
  const origin = request.headers.get('origin')
  const referer = request.headers.get('referer')
  const host = request.headers.get('host')
  if (!host) return false
  const expected = new Set([`https://${host}`, `http://${host}`])
  if (origin && expected.has(origin)) return true
  if (referer) {
    try {
      const refUrl = new URL(referer)
      if (refUrl.host === host) return true
    } catch {
      return false
    }
  }
  return false
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: await adminApi('crossOriginRequestRejected') }, { status: 403 })
  }
  if (request.headers.get('x-requested-with') !== 'jeffi-admin') {
    return NextResponse.json({ error: await adminApi('missingRequiredHeader') }, { status: 403 })
  }

  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'merchant_sync:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const body = await request.json().catch(() => ({}))
  const productId: string | undefined = body.productId
  const mode: string | undefined = body.mode
  // `brandIds` / `categoryIds` push only those brands or categories (a category includes its sub-categories).
  const scope = parsePushScope(body)

  try {
    // Validation preview: map one product and check it against Amazon's schema WITHOUT
    // publishing. Safe even when AMAZON_PUSH_DISABLED=true.
    if (mode === 'validate') {
      if (!productId) return NextResponse.json({ error: 'productId required for validate mode' }, { status: 400 })
      const results = await validateProductForAmazon(productId)
      return NextResponse.json({ success: true, mode: 'validate', results })
    }

    // Dry run: report ASIN-match + listability across a sample of products. Writes nothing.
    if (mode === 'dryrun') {
      const limit = Math.min(500, Math.max(1, Number(body.limit) || 100))
      const report = await dryRunAmazonSync(limit, scope)
      return NextResponse.json({ success: true, mode: 'dryrun', report })
    }

    if (productId) {
      await syncProductToAmazon(productId)
      return NextResponse.json({ success: true, mode: 'single' })
    }

    const result = await syncAllProductsToAmazon(scope)
    if (result.errors.length > 0) {
      await sendAmazonSyncFailureEmail(result)
    }
    return NextResponse.json({ success: true, mode: scope ? 'scoped' : 'full', ...result })
  } catch (err: any) {
    if (err instanceof AmazonSyncInProgressError) {
      return NextResponse.json({ error: err.message, inProgress: true }, { status: 409 })
    }
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const isCron = verifyCronRequest(request)

  if (!isCron) {
    const admin = await authenticateAdmin(request)
    if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasScope(admin.role, admin.scopes, 'merchant_sync:read'))
      return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
  }

  try {
    const result = await syncAllProductsToAmazon()
    if (result.errors.length > 0) {
      await sendAmazonSyncFailureEmail(result)
    }
    return NextResponse.json({ success: true, ...result })
  } catch (err: any) {
    if (err instanceof AmazonSyncInProgressError) {
      return NextResponse.json({ error: err.message, inProgress: true }, { status: 409 })
    }
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
