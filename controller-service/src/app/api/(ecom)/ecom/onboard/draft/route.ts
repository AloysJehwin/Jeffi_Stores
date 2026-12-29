import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { saveDraft, getDraft } from '@/lib/tenant-registry'
import { WIZARD_STEPS } from '@controller/app/(ecom)/ecom/onboard/steps'
import { takesWhatsapp, whatsappOf } from '@controller/app/(ecom)/ecom/onboard/store-details'
import { allowWhatsAppNews, endWhatsAppNews } from '@controller/lib/ecom/whatsapp-opt-in'
import { getStudioSession } from '@controller/lib/site-studio/sessions'
import { studioStoreContextFrom, syncStudioStore } from '@controller/lib/site-studio/context'
import { isGstin, isPan } from '@controller/lib/catalog/tax-ids'
import { HOME_COUNTRY, draftRegion, signupAccess } from '@controller/lib/region/signup-countries'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const owner = await resolveOwnerSession(sid, extractSessionSignals(request))
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })
  const draft = await getDraft(owner.id)
  return NextResponse.json({ draft: draft ?? null })
}

const Schema = z.object({
  step: z.number().int().min(0).max(WIZARD_STEPS.length - 1),
  data: z.record(z.string(), z.unknown()),
})

/** The Store step's WhatsApp box. Never ticked changes nothing: they may have said yes on the account page. */
async function saveWhatsAppNews(ownerId: string, data: Record<string, any>) {
  const c = data.contact
  if (typeof c?.whatsappNews !== 'boolean') return
  if (c.whatsappNews) {
    const phone = whatsappOf(c, data.region?.country)
    if (typeof phone === 'string' && takesWhatsapp(phone)) await allowWhatsAppNews(ownerId, phone)
  } else if ((await getDraft(ownerId))?.data?.contact?.whatsappNews === true) await endWhatsAppNews(ownerId)
}

export async function POST(request: NextRequest) {
  const sid = (await cookies()).get(OWNER_COOKIE)?.value
  const owner = await resolveOwnerSession(sid, extractSessionSignals(request))
  if (!owner) return NextResponse.json({ error: await controllerApi('notSignedIn') }, { status: 401 })

  const raw = await request.json().catch(() => null)
  if (!raw) return NextResponse.json({ error: await controllerApi('invalidJson') }, { status: 400 })
  const parsed = Schema.safeParse(raw)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })

  const data = parsed.data.data as Record<string, any>
  // A draft keeps a PAN or GSTIN only in its proper shape (the Business and GST steps ask again). Rejecting the
  // save instead would lose everything else typed since the last one.
  for (const [k, ok] of [['pan', isPan], ['gstNumber', isGstin]] as const) {
    if (!(k in data)) continue
    const v = typeof data[k] === 'string' ? data[k].trim().toUpperCase() : ''
    data[k] = ok(v) ? v : ''
  }
  // The country is kept only when it is one we know and may offer; the waitlist flag and the address we write to
  // when it opens are set here, never taken from the browser.
  if ('region' in data) {
    const region = draftRegion(data.region)
    const access = region ? signupAccess(region.country, region.country !== HOME_COUNTRY && (await intlSignupsEnabled())) : 'blocked'
    if (!region || access === 'blocked') delete data.region
    else if (access === 'waitlist') data.region = { country: region.country, waitlist: true, email: owner.email }
    else data.region = { country: region.country, currency: region.currency, timeZone: region.timeZone }
  }
  await saveWhatsAppNews(owner.id, data).catch(err => console.warn('[onboard] WhatsApp news not saved', (err as Error)?.message))
  await saveDraft(owner.id, parsed.data.step, data)
  // The studio's preview shows the Store step's details: bring an existing session up to date (no AI runs).
  await getStudioSession(owner.id)
    .then(s => (s ? syncStudioStore(s, studioStoreContextFrom(data)) : null))
    .catch(err => console.warn('[onboard] studio not synced', (err as Error)?.message))
  return NextResponse.json({ ok: true })
}
