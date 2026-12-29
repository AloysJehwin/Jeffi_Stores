import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { requestBodyLimit, UPLOAD_MAX_BYTES } from '@/lib/shared/upload-limits'

const root = path.resolve(__dirname, '../../../../..')
const MB = 1024 * 1024
const ordinary = 10 * MB + 64 * 1024

// Each route that advertises more than 10 MB, so a renamed route cannot silently fall back to 10 MB.
const LARGE: [url: string, route: string][] = [
  ['/api/admin/drive/files', 'admin-service/src/app/api/(admin)/admin/drive/files'],
  ['/api/admin/support/sessions/s1/attachments', 'admin-service/src/app/api/(admin)/admin/support/sessions/[sessionId]/attachments'],
  ['/api/admin/whatsapp/chats/s1/attachments', 'admin-service/src/app/api/(admin)/admin/whatsapp/chats/[sessionId]/attachments'],
  ['/api/admin/customers/c1/notes', 'admin-service/src/app/api/(admin)/admin/customers/[id]/notes'],
  ['/api/admin/data-source/import', 'admin-service/src/app/api/(admin)/admin/data-source/import'],
  ['/api/admin/ajio/reports', 'admin-service/src/app/api/(admin)/admin/ajio/reports'],
  ['/api/admin/ajio/stock/file', 'admin-service/src/app/api/(admin)/admin/ajio/stock/file'],
  ...['ajio', 'flipkart', 'myntra'].flatMap(c =>
    ['listings', 'listings/export', 'settlements/import'].map((r): [string, string] => [`/api/admin/${c}/${r}`, `admin-service/src/app/api/(admin)/admin/${c}/${r}`])
  ),
  ['/api/admin/ecom/outreach/lists', 'controller-service/src/app/api/(admin)/admin/ecom/outreach/lists'],
  ['/api/admin/ecom/outreach/lists/preview', 'controller-service/src/app/api/(admin)/admin/ecom/outreach/lists/preview'],
  ['/api/admin/ecom/outreach/agents/a1/jobs/import', 'controller-service/src/app/api/(admin)/admin/ecom/outreach/agents/[id]/jobs/import'],
  ['/api/admin/ecom/support/incidents/i1/files', 'controller-service/src/app/api/(admin)/admin/ecom/support/incidents/[id]/files'],
  ['/api/ecom/support/incidents/files', 'controller-service/src/app/api/(ecom)/ecom/support/incidents/files'],
  ['/api/support/sessions/s1/attachments', 'storefront-service/src/app/api/(public)/support/sessions/[sessionId]/attachments'],
  ['/api/gallery/upload', 'storefront-service/src/app/api/(public)/gallery/upload'],
  ['/api/staff/notes', 'storefront-service/src/app/api/(public)/staff/notes'],
  ['/api/reviews', 'storefront-service/src/app/api/(public)/reviews'],
  ['/api/forms/spring/submit', 'storefront-service/src/app/api/(public)/forms/[slug]/submit'],
  ['/api/vault/local/vault-staging/a/b.pdf', 'storefront-service/src/app/api/(public)/vault/local/[...path]'],
]

describe('upload limits', () => {
  it.each(LARGE)('%s takes a full upload', (url, route) => {
    expect(requestBodyLimit(url)).toBe(UPLOAD_MAX_BYTES + 64 * 1024)
    expect(existsSync(path.join(root, route, 'route.ts'))).toBe(true)
  })

  it('keeps every other path at 10 MB', () => {
    for (const url of ['/api/auth/login', '/api/admin/drive/files/f1', '/api/reviews/amp', '/api/staff/notes/transcribe', '/api/ecom/support/incidents', '/']) {
      expect(requestBodyLimit(url)).toBe(ordinary)
    }
  })

  it('has Next hold more than the largest body it lets through', () => {
    const { baseConfig } = createRequire(__filename)(path.join(root, 'infra/shared/store-core/next.base.js'))
    for (const app of ['controller', 'storefront', 'admin', 'business']) {
      expect(baseConfig({ app }).experimental.middlewareClientMaxBodySize).toBeGreaterThan(UPLOAD_MAX_BYTES + 512 * 1024)
    }
  })
})
