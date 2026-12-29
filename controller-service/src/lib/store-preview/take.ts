import 'server-only'
import { getDraft, saveDraft } from '@/lib/tenant-registry'
import { HOME_COUNTRY, signupCurrency, signupTimeZone } from '@controller/lib/region/signup-countries'
import { TRADE_CATEGORY } from './examples'
import type { StorePreview } from './model'
import { noteTaken } from './store'

/** What a preview fills into the sign-up form (OnboardWizard reads these keys). */
function known(p: Pick<StorePreview, 'name' | 'trade' | 'city' | 'country'>): Record<string, unknown> {
  const abroad = p.country !== HOME_COUNTRY
  return {
    displayName: p.name,
    productCats: [TRADE_CATEGORY[p.trade]],
    region: {
      country: p.country,
      ...(abroad ? { currency: signupCurrency(p.country) ?? undefined, timeZone: signupTimeZone(p.country) ?? undefined } : {}),
    },
  }
}

const empty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length)

/**
 * "Make this my store": the owner's sign-up starts with what the preview knows, and what they typed themselves stays.
 * The look isn't applied here: a design is chosen, and paid or covered by a coupon, in the sign-up.
 */
export async function takePreview(p: StorePreview, ownerId: string): Promise<void> {
  const draft = await getDraft(ownerId)
  if (!draft || draft.status === 'draft') {
    const data: Record<string, unknown> = { ...(draft?.data ?? {}) }
    for (const [k, v] of Object.entries(known(p))) if (empty(data[k])) data[k] = v
    const contact = (data.contact && typeof data.contact === 'object' ? data.contact : {}) as Record<string, unknown>
    if (p.city && empty(contact.city)) data.contact = { ...contact, city: p.city }
    await saveDraft(ownerId, draft?.current_step ?? 0, data)
  }
  await noteTaken(p.token, ownerId)
}
