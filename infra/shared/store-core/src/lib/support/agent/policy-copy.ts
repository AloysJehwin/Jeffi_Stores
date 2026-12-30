import 'server-only'
import { getPolicyBySlug, type Policy, type Section } from '@/lib/legals/policies'
import { getStoreLegalContext } from '@/lib/legals/store-policies'
import { buildTenantPolicies } from '@/lib/legals/template'
import type { StoreRegion } from '@jeffi/i18n'

// The support chat's copy of a store policy: as the store's legal pages print it, less the phone number they may carry
// (a shopper is never given one here). Abroad it is in the customer's language where the store has the page translated:
// a translation is found by its place on the printed page, so a line that names the number stays in the original, as in
// the order mail's terms.

const lines = (s: Section | undefined) => [s?.body ?? []].flat()

/** `lang`: the customer's. Null for a topic the store has no page for. */
export async function supportPolicy(slug: string, region: StoreRegion, lang: string | null): Promise<Policy | null> {
  const { info } = await getStoreLegalContext()
  // The flagship's own pages.
  if (!info) return getPolicyBySlug(slug) ?? null
  const [printed, plain] = [info, { ...info, phone: undefined }].map(i => buildTenantPolicies(i, region).find(p => p.slug === slug))
  if (!printed || !plain) return null
  if (region.isIndia || !lang) return plain
  const [{ localizePolicies }, { contentLocaleFor }] = await Promise.all([import('@/lib/i18n/content/site-content'), import('@/lib/i18n/content/overlay')])
  const locale = await contentLocaleFor(lang)
  if (!locale) return plain
  const [shown] = await localizePolicies([printed], locale)
  if (!shown) return plain
  return {
    ...plain,
    title: shown.title,
    sections: plain.sections.map((s, i) => ({
      heading: shown.sections[i]?.heading ?? s.heading,
      body: lines(s).map(line => lines(shown.sections[i])[lines(printed.sections[i]).indexOf(line)] ?? line),
    })),
  }
}
