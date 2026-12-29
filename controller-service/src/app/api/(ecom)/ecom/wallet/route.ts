import { NextRequest, NextResponse } from 'next/server'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { getTenantWallet } from '@/lib/payments/wallet'
import { pageRate, shownWallet, topupTerms } from '@controller/lib/billing/wallet-currency'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const [w, t] = await Promise.all([getTenantWallet(ctx.tenant.id, 100), topupTerms(ctx.tenant.id)])
  const rate = pageRate(w, t)
  if (!rate) return NextResponse.json({ balance: w.balance, minBalance: w.minBalance, currency: w.currency, ledger: w.ledger })
  // A store paying in its own currency sees the wallet in it, as on the Wallet page.
  const s = shownWallet(w, rate)
  return NextResponse.json({ balance: s.balance, minBalance: s.minBalance, currency: s.currency, ledger: s.ledger })
}
