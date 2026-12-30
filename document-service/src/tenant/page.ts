import { readFileSync } from 'node:fs'
import { queryOne } from '@jeffi/tenancy'
import { googleTagId } from '@jeffi/api-contracts'
import { localeDir } from '@jeffi/i18n'

// Tailwind compiled from the view components at build time (npm run build:css) and inlined: the pages
// must not depend on a CDN (tenant CSP) or on a static-file route.
const CSS = readFileSync(new URL('./views/styles.css', import.meta.url), 'utf8')
export function page(title: string, body: string, head = '', lang = 'en') {
  // Left to right is the default, so only an Arabic page carries dir.
  const dir = localeDir(lang) === 'rtl' ? ' dir="rtl"' : ''
  return `<!doctype html><html lang="${lang}"${dir}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>${head}<style>${CSS}body{margin:0;background:#f3f4f6}</style></head><body>${body}</body></html>`
}

// The store's own Google tag (site_settings.google_tag_id), the flagship's too; none set loads nothing, as on the storefront.
export async function storeTagId(): Promise<string | null> {
  const row = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'google_tag_id'`).catch(() => null)
  return googleTagId(row?.value) ?? null
}
