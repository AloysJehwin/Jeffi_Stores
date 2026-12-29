// Platform-tenant CATALOG seeder. Bypasses /system-templates/install (which
// requires a real tenant_context row); writes directly via upsertTemplate to
// the unified DB using the platform sentinel tenantId.
import { db } from '../src/db.js'
import * as tpl from '../src/templates-v2.js'
import { CATALOG, WA_APPROVED_SIDS, platformOwn, type TemplateSeed } from '../seed/catalog.js'
import { TRANSLATIONS } from '../seed/translations.js'

const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000'
const force = process.argv.includes('--force')
const dryRun = process.argv.includes('--dry-run')

// An SMS with a DLT template id may only go out as that registered text: a stored copy with another body or id is brought up to it.
const dltStale = (seed: TemplateSeed, t: tpl.FullTemplate) =>
  seed.channel === 'sms' && !!seed.dltTemplateId && (t.variant.dlt?.dlt_template_id !== seed.dltTemplateId || t.version?.body !== seed.body)

let created = 0, skipped = 0
const missing: string[] = []
const seeds = [...CATALOG, ...TRANSLATIONS]
for (const seed of seeds) {
  const locale = seed.locale ?? 'en'
  const existing = await tpl.findBySlug(db, PLATFORM_TENANT_ID, seed.channel, seed.slug, locale)
  // A missing language hands back the current copy, so compare the language too.
  if (existing && existing.variant.locale === locale && !force && !dltStale(seed, existing)) { skipped++; continue }
  if (dryRun) { missing.push(`${seed.channel}:${seed.slug}${locale === 'en' ? '' : `:${locale}`}`); created++; continue }
  // Approved SIDs belong to the catalog's own copy, never to a translation.
  const providerRef = seed.channel === 'whatsapp' && !TRANSLATIONS.includes(seed) ? WA_APPROVED_SIDS[seed.slug] : undefined
  const { dltTemplateId, ...rest } = seed
  const t = await tpl.upsertTemplate(db, PLATFORM_TENANT_ID, {
    ...rest,
    dlt_template_id: dltTemplateId,
    provider_ref: providerRef ?? seed.provider_ref,
    publish: true,
  }, 'store', platformOwn(seed) ? { stores: 'private' } : {})
  if (providerRef && t.variant) await tpl.setApprovalStatus(db, t.variant.id, { status: 'approved', raw: 'approved' })
  created++
}
console.log(JSON.stringify(dryRun ? { would_create: missing, skipped, total: seeds.length } : { created, skipped, total: seeds.length }))
await db.end()
