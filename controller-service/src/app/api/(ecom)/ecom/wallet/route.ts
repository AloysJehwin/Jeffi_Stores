import { NextRequest, NextResponse } from 'next/server'
import { ownerApi } from '@controller/lib/ecom/owner-api'
import { getTenantWallet } from '@/lib/payments/wallet'
import { shownWallet } from '@controller/lib/billing/wallet-currency'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const ctx = await ownerApi(request)
  if (ctx instanceof NextResponse) return ctx
  const w = await getTenantWallet(ctx.tenant.id, 100)
  if (!w.shown) return NextResponse.json({ balance: w.balance, minBalance: w.minBalance, currency: w.currency, ledger: w.ledger })
  // A store paying in its own currency sees the wallet in it.
  const s = shownWallet(w)
  return NextResponse.json({ balance: s.balance, minBalance: s.minBalance, currency: s.currency, ledger: s.ledger })
}
