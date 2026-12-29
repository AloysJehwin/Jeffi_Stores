import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { cookies } from 'next/headers'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { recordBankAccount } from '@controller/lib/payments/bank-verify'
import { pinnedStoreOf } from '@controller/lib/ecom/owner-api'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const Schema = z.object({
  accountNumber: z.string().min(9).max(18),
  ifsc: z.string().min(11).max(11),
  holderName: z.string().min(1).max(200),
  // Optional: customers can pay this UPI ID directly (tenants.upi_mode 'manual'); blank clears it.
  upiId: z.string().trim().max(120).regex(/^[\w.\-]{2,}@[a-zA-Z]{2,}$/, 'A UPI ID looks like name@bank').optional().or(z.literal('')),
})

// Owner submits bank details → format-checked and recorded 'unverified' against the owner for Route
// settlements. That is accepted for go-live: Razorpay validates the account when the Route linked
// account is configured. The payouts page names its store (?tenant=): a bank row pinned to that store takes the
// details and its account is the one told, never the owner's (lib/ecom/owner-api pinnedStoreOf).
export async function POST(request: NextRequest) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const owner = await resolveOwnerSession(sid, extractSessionSignals(request))
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })

  const raw = await request.json().catch(() => null)
  if (!raw) return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  const parsed = Schema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })

  const { accountNumber, ifsc, holderName } = parsed.data
  const upiId = parsed.data.upiId || undefined

  const pinnedTo = await pinnedStoreOf(request, owner.id)
  const result = await recordBankAccount(
    owner.id,
    {
      accountNumber,
      ifsc: ifsc.toUpperCase(),
      holderName,
      upiId,
    },
    pinnedTo ?? undefined
  )
  if (result.status === 'failed') {
    return NextResponse.json(
      { status: result.status, verifiedName: null, reason: result.reason ?? null },
      { status: 400 }
    )
  }

  // Push to Route when the owner already has a linked account. Storing the correction locally
  // was not enough: Razorpay keeps settling to the old account until its settlement config is
  // updated, so a bank fixed here never reached the place the money actually goes.
  let settlement: { ok: boolean; error?: string } | null = null
  const { getOwnerBankWithRoute, getPinnedBankWithRoute, saveBankVerification, savePinnedBank } = await import('@/lib/tenant-registry')
  const existing = await (pinnedTo ? getPinnedBankWithRoute(pinnedTo) : getOwnerBankWithRoute(owner.id)).catch(() => null)
  if (existing?.linkedAccountId) {
    const { configureRouteSettlement } = await import('@/lib/payments/razorpay-route')
    settlement = await configureRouteSettlement(existing.linkedAccountId, {
      accountNumber,
      ifsc: ifsc.toUpperCase(),
      beneficiaryName: result.verifiedName ?? holderName,
    })
    // Razorpay is the authority on whether this account can receive money, so its answer —
    // not the local format check — decides what the owner is shown.
    const verdict = {
      accountNumber,
      ifsc: ifsc.toUpperCase(),
      holderName,
      upiId,
      status: settlement.ok ? ('verified' as const) : ('failed' as const),
      ref: settlement.ok ? 'route_settlement' : 'route_rejected',
      verifiedName: result.verifiedName ?? holderName,
    }
    await (pinnedTo ? savePinnedBank(pinnedTo, verdict) : saveBankVerification({ ownerId: owner.id, ...verdict })).catch(() => {})
  }

  const ok = settlement ? settlement.ok : true
  return NextResponse.json(
    {
      status: settlement ? (settlement.ok ? 'verified' : 'failed') : result.status,
      verifiedName: result.verifiedName ?? null,
      reason: settlement?.error ?? result.reason ?? null,
      pushedToRoute: !!settlement,
    },
    { status: ok ? 200 : 400 }
  )
}
