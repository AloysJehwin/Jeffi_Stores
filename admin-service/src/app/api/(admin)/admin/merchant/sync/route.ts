import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import {
  isMerchantSyncRunning,
  syncAllProductsToMerchant,
  syncProductToMerchant,
  sendSyncFailureEmail,
  MerchantSyncInProgressError,
} from '@/lib/merchant/sync'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { recordCronRun, type CronOutcome } from '@/lib/shared/cron-record'
import { parsePushScope } from '@/lib/channels/brand-approvals'
import { afterAnswer } from '@/lib/channels/route'
import { adminApi } from '@/lib/i18n/api-text'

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
    } catch (err) {
      console.error('[route]', err)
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
  // `brandIds` / `categoryIds` push only those brands or categories (a category includes its sub-categories).
  const scope = parsePushScope(body)

  try {
    if (productId) {
      await syncProductToMerchant(productId)
      return NextResponse.json({ success: true, mode: 'single' })
    }

    const result = await syncAllProductsToMerchant(scope)
    if (result.errors.length > 0) {
      await sendSyncFailureEmail(result)
    }
    return NextResponse.json({ success: true, mode: scope ? 'scoped' : 'full', ...result })
  } catch (err: any) {
    if (err instanceof MerchantSyncInProgressError) {
      return NextResponse.json({ error: err.message, inProgress: true }, { status: 409 })
    }
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

/** A sync that ends sooner than this (Google refuses the store's access, say) gives the scheduler its result. */
const WAIT_MS = 15_000

/** The nightly sync, in the store's own cron log when it ends. Failed when nothing got through and there was a reason. */
async function nightlySync(): Promise<CronOutcome> {
  try {
    const result = await syncAllProductsToMerchant()
    const off = result.errors.find(e => e.sku === '__config__' || e.sku === '__disabled__')
    if (result.errors.length > 0 && !off) await sendSyncFailureEmail(result)
    const ok = result.synced > 0 || !result.errors.length || !!off
    const detail = off ? { skipped: off.error } : { synced: result.synced, deleted: result.deleted, notSynced: result.errors.length }
    return await recordCronRun('merchant_sync', ok, ok ? undefined : result.errors[0].error, detail)
  } catch (err: any) {
    console.error('[merchant] nightly sync failed', err)
    return await recordCronRun('merchant_sync', false, err?.message || 'the sync failed')
  }
}

export async function GET(request: NextRequest) {
  if (verifyCronRequest(request)) {
    if (await isMerchantSyncRunning()) return NextResponse.json({ skipped: 'running' })
    const run = nightlySync()
    const ended = await Promise.race([run, new Promise<null>(resolve => setTimeout(resolve, WAIT_MS, null))])
    if (ended) return NextResponse.json(ended, { status: ended.ok ? 200 : 502 })
    // A big catalogue takes longer than the scheduler waits (22,000 products: 40 minutes).
    await afterAnswer(() => run)
    return NextResponse.json({ started: true }, { status: 202 })
  }

  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'merchant_sync:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  try {
    const result = await syncAllProductsToMerchant()
    if (result.errors.length > 0) {
      await sendSyncFailureEmail(result)
    }
    return NextResponse.json({ success: true, ...result })
  } catch (err: any) {
    if (err instanceof MerchantSyncInProgressError) {
      return NextResponse.json({ error: err.message, inProgress: true }, { status: 409 })
    }
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
