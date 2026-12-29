import 'server-only'
import { priceChanged, type Money, type WalletRate } from '@jeffi/pricing'
import type { Owner } from '@/lib/tenant-registry'
import { walletCanPay } from '@/lib/payments/wallet'
import { itemPriceFor } from '@controller/lib/region/item-price'
import { aiUnavailable, fail, showcaseElsewhere, sseResponse, studioView } from '@controller/lib/site-studio/http'
import { buildRunning, claimPaidBuild, type StudioSession } from '@controller/lib/site-studio/sessions'
import { allowanceOf } from '@controller/lib/site-studio/allowance'
import { reload } from '@controller/lib/site-studio/build'
import { runShowcasePaidBuild, WALLET_URL } from './build'
import { sessionShowcase } from './site'
import { showcaseWalletTenant } from '@controller/lib/showcase/billing'
import { moneyToAdd, priceFields, priceView, priceWords, seenPrice, walletFields, walletMoney } from '@controller/lib/showcase/price-view'
import { requestLocale } from '@controller/lib/showcase/request-locale'
import { holdCharge, walletCharge } from '@controller/lib/showcase/wallet-price'
import { ensureShowcaseWorkspace } from '@/lib/showcase/workspace'

// The studio's generate (and "design this page again") for a Showcase whose free AI design was used before the
// ready-made designs: a redesign at the price list's price (showcase_redesign) from the workspace's wallet, so the client
// says it expects to pay (`expect: 'paid'`, with the `price` it showed, or `priceInr` in rupees), and a wallet that can't
// cover the price gets a 402 (code wallet_low) with what to add and where, before anything runs. Any other Showcase has
// no free AI design: it is designed from the ready-made ones (410, code design_step).

/** What a wallet short of a redesign must add. Like every wallet charge, the redesign leaves the wallet's minimum
 *  balance (set per workspace, ₹0 unless an admin set one) in place. */
function shortText(w: { balance: number; floor: number; shortInr: number }, price: Money, rate: WalletRate | null): string {
  const keeps = w.floor > 0 ? `, and keeps ${priceWords(walletMoney(w.floor, rate))} as its minimum balance` : ''
  return `Add ${priceWords(moneyToAdd(w.shortInr, rate))} to your wallet to design your page again. A redesign costs ${priceWords(price)}; your wallet has ${priceWords(walletMoney(w.balance, rate))}${keeps}.`
}

const UNCHECKED = 'Your workspace wallet could not be checked just now. Try again in a moment.'

export async function showcaseGenerate(_owner: Owner, session: StudioSession, body: Record<string, unknown> | null): Promise<Response> {
  if (allowanceOf(session).free !== 'used') return showcaseElsewhere()
  if (!session.direction) return fail('Choose a design direction first.', 409)
  const site = await sessionShowcase(session)
  if (!site) return fail('Save your business details first.', 409)
  if (buildRunning(session)) return fail('Your page is already being designed.', 409, { code: 'running' })
  const down = await aiUnavailable()
  if (down) return down

  // The site's workspace pays, else its business's (never another business's); a draft with neither gets the workspace
  // its first publish would give it, so its wallet can be topped up.
  const [locale, known] = await Promise.all([requestLocale(), showcaseWalletTenant(site)])
  const price = await itemPriceFor('showcase_redesign', { tenantId: known }).catch(() => null)
  if (!price) return fail(UNCHECKED, 503, { code: 'wallet_unavailable' })
  const priced = priceFields(price, locale)
  if (body?.expect !== 'paid' || priceChanged(seenPrice(body.price ?? body.priceInr), price)) {
    return fail(`Your free design is used. Designing your page again costs ${priceWords(price)} from your wallet.`, 409, { code: 'price_changed', ...priced })
  }
  const tenantId = known ?? (await ensureShowcaseWorkspace(site).catch(() => null))
  if (!tenantId) return fail(`A redesign costs ${priceWords(price)} from your workspace's wallet, and your workspace isn't ready yet. Try again in a moment.`, 402, { code: 'wallet_low', ...priced, topUpUrl: null })
  const charge = await walletCharge(tenantId, price)
  const wallet = charge.ok ? await walletCanPay(tenantId, charge.inr).catch(() => null) : null
  if (!charge.ok || !wallet) return fail(UNCHECKED, 503, { code: 'wallet_unavailable', ...priced })
  if (!wallet.ok) {
    return fail(shortText(wallet, price, charge.rate), 402, {
      code: 'wallet_low',
      ...walletFields(wallet, charge.rate, locale),
      ...(charge.rate ? {} : { minBalanceInr: wallet.floor }),
      minBalance: priceView(walletMoney(wallet.floor, charge.rate), locale),
      ...priced,
      topUpUrl: WALLET_URL,
    })
  }
  if (!(await holdCharge(tenantId, charge))) return fail(UNCHECKED, 503, { code: 'wallet_unavailable', ...priced })
  const claimed = await claimPaidBuild(session.id)
  if (!claimed) return fail('Your page is busy. Try again in a moment.', 409, { code: 'running' })
  return sseResponse(async send => {
    await runShowcasePaidBuild(claimed, { ...site, tenantId }, send, { price, charge, locale })
    send('done', await studioView(await reload(claimed.id), locale))
  })
}
