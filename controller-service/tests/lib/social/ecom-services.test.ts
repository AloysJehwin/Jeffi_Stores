import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn().mockResolvedValue([]) }))

import { ecomServices, ecomSubject } from '@controller/lib/social/ecom-services'

describe('ecomServices(locale)', () => {
  it('reads Hindi names and links the /hi/ pages', async () => {
    const hi = await ecomServices('hi')
    const en = await ecomServices()
    const products = hi.find(s => s.id === 'app:products')!
    expect(products.name).toBe('प्रोडक्ट और वेरिएंट')
    expect(products.name).not.toBe(en.find(s => s.id === 'app:products')!.name)
    expect(products.url).toMatch(/\/hi\/apps\/products$/)
    expect(en.find(s => s.id === 'app:products')!.url).toMatch(/[^i]\/apps\/products$/)
    expect(hi.find(s => s.id === 'service:svcShowcase')!.url).toMatch(/\/hi\/pricing$/)
  })

  it('resolves a run\'s subject in the post\'s language', async () => {
    const load = vi.fn(ecomServices)
    const s = await ecomSubject(load)({ kind: 'service', id: 'app:products' }, 0, 'hi')
    expect(load).toHaveBeenCalledWith('hi')
    expect(s?.url).toMatch(/\/hi\/apps\/products$/)
  })
})
