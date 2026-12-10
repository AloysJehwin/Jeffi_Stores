// Submits library templates (seed/library/README.md) to a store's own WhatsApp account, the one on its Meta number.
// Dry run unless --apply. Meta allows 100 new templates an hour, so one run sends at most --limit (default 90).
// npm run wa:library:submit -- --tenant <id> [--domain orders,payments] [--locale en,hi] [--audience customer] [--limit 90] [--apply]

import { librarySeeds } from '../seed/library.js'
import { listStoreTemplates, submitStoreTemplates } from '../src/wa-meta.js'

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined }
const list = (k: string) => arg(k)?.split(',').map(s => s.trim()).filter(Boolean)
const tenant = arg('tenant')
if (!tenant) { console.error('--tenant <id> is required'); process.exit(1) }
const domains = list('domain'), locales = list('locale'), audiences = list('audience')
const limit = Math.min(Number(arg('limit') ?? 90), 100)

const entries = librarySeeds().filter(s =>
  (!domains || domains.includes(s.slug.split('/')[0])) &&
  (!locales || locales.includes(s.locale ?? 'en')) &&
  (!audiences || audiences.some(a => s.tags?.includes(a))))
const tracked = new Set((await listStoreTemplates(tenant)).map(r => `${r.slug}|${r.locale}`))
const fresh = entries.filter(s => !tracked.has(`${s.slug}|${s.locale ?? 'en'}`))
console.log(`${entries.length} library templates match, ${fresh.length} not on this store's account yet; ${Math.ceil(fresh.length / limit)} run(s) of ${limit}`)

if (!process.argv.includes('--apply')) {
  for (const s of fresh.slice(0, limit)) console.log(`  would submit ${s.slug} [${s.locale}] ${s.meta_category}`)
  console.log('Dry run: add --apply to submit.')
  process.exit(0)
}
const results = await submitStoreTemplates(tenant, { entries, limit })
const by = results.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {})
console.log(`submitted ${results.length}: ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', ')}`)
for (const r of results.filter(r => r.status === 'failed')) console.log(`  failed ${r.slug}: ${r.reason}`)
process.exit(0) // tenant pools stay open otherwise
