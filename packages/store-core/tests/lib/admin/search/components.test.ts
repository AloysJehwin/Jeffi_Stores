import { describe, it, expect } from 'vitest'
import { adminComponentEntries } from '@/lib/admin/search/components'
import { INDIA_REGION, parseStoreRegion, type StoreRegion } from '@/lib/region/store-region'

const scopes = ['settings:read', 'settings:write', 'delhivery:read']
const pages = async (region?: StoreRegion) =>
  new Set((await adminComponentEntries({ role: 'super_admin', scopes, region })).map(e => e.href.split(/[?#]/)[0]))

describe('adminComponentEntries', () => {
  it("offers no field of a page the store's country doesn't have", async () => {
    const [india, unread, germany] = [await pages(INDIA_REGION), await pages(), await pages(parseStoreRegion({ store_country: 'DE' }))]
    for (const page of ['/admin/settings/shipping', '/admin/settings/taxes']) {
      expect(india).not.toContain(page)
      expect(unread).not.toContain(page)
      expect(germany).toContain(page)
    }
    expect(india).toContain('/admin/delhivery')
    expect(germany).not.toContain('/admin/delhivery')
  })
})
