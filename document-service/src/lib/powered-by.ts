import { controlPlanePool, currentTenant, queryOne, PLATFORM_TENANT_ID } from '@jeffi/tenancy'
import { getTranslator } from '@jeffi/i18n/load'

// The "Made with Jeffi Commerce" line in an invoice's footer. Mirrors infra/shared/store-core/src/lib/branding:
// powered-by.ts for the link (its ?ref and UTM shape is shared with the Traffic report and the referral programme,
// keep the two in step) and powered-by-server.ts for which stores show it (plan, then the Site controls switch).

export interface PoweredByLine {
  label: string
  href: string
}

/** The ecom landing URL with the store's credit, as store-core's poweredByHref({ surface: 'invoice' }). */
export function invoicePoweredByHref(slug: string, locale?: string | null, env: Record<string, string | undefined> = process.env): string {
  const root = env.PLATFORM_ROOT_DOMAIN || env.PLATFORM_DOMAIN || 'jeffistores.in'
  const origin = (env.NEXT_PUBLIC_ECOM_URL || `https://ecom.${root}`).replace(/\/+$/, '')
  const prefix = locale && locale !== 'en' ? `/${locale}` : ''
  const s = encodeURIComponent(slug)
  return `${origin}${prefix}/?ref=${s}&utm_source=jeffi_invoice&utm_medium=powered_by&utm_campaign=${s}`
}

/** Basic (or no plan) always shows the link; every paid plan shows it unless the store turned it off. */
export function showPoweredBy({ plan, hidden }: { plan?: string | null; hidden?: boolean }): boolean {
  if (!plan || plan === 'basic') return true
  return !hidden
}

// null when the control plane can't answer: the link shows, as in the store apps.
async function planOf(tenantId: string): Promise<string | null> {
  try {
    const r = await controlPlanePool().query(`SELECT p.slug AS plan FROM tenants t JOIN plans p ON p.id = t.plan_id WHERE t.id = $1`, [tenantId])
    // Jeffi Stores before its row exists is Enterprise, as the store apps' plan gate has it.
    return r.rows[0]?.plan ?? (tenantId === PLATFORM_TENANT_ID ? 'enterprise' : 'basic')
  } catch {
    return null
  }
}

async function hiddenByStore(): Promise<boolean> {
  const row = await queryOne<{ value: string | null }>(`SELECT value FROM site_settings WHERE key = 'feature_powered_by_enabled'`)
  const v = row?.value
  return v != null && v !== '' && v.toLowerCase() !== 'true'
}

async function resolveLine(linkLocale: string, labelLocale: string): Promise<PoweredByLine | null> {
  try {
    const t = currentTenant()
    const [plan, hidden] = await Promise.all([planOf(t?.tenantId ?? PLATFORM_TENANT_ID), hiddenByStore()])
    if (!showPoweredBy({ plan, hidden })) return null
    const tr = await getTranslator(labelLocale, 'email')
    return { label: tr('poweredBy'), href: invoicePoweredByHref(t?.slug ?? 'flagship', linkLocale) }
  } catch {
    return null
  }
}

/**
 * The current store's invoice footer line, or null when its plan or Site controls hide it. Never throws and never
 * holds up the invoice: a lookup slower than `timeoutMs` prints no line. The label goes in `labelLocale`, the language
 * the PDF can draw; the link lands in the reader's.
 */
export function invoicePoweredBy(linkLocale: string, labelLocale: string = linkLocale, timeoutMs = 1500): Promise<PoweredByLine | null> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), timeoutMs)
    resolveLine(linkLocale, labelLocale).then(line => {
      clearTimeout(timer)
      resolve(line)
    })
  })
}
