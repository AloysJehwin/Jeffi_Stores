import { describe, it, expect, vi } from 'vitest'

vi.mock('next-intl/server', () => ({ getLocale: async () => 'en', getTranslations: async () => (key: string) => key }))
vi.mock('@controller/lib/ecom/seo', () => ({
  ecomMetadata: async (o: { path: string }) => ({ alternates: { canonical: o.path } }),
  faqLd: (items: unknown[]) => ({ items }),
}))

import Page, { generateMetadata } from '@controller/app/(ecom)/ecom/partners/page'

describe('partners page', () => {
  it('sets its canonical path and renders the FAQ structured data from the config', async () => {
    expect((await generateMetadata()).alternates?.canonical).toBe('/partners')
    const el: any = await Page()
    expect(el).toBeTruthy()
    expect(JSON.stringify(el)).toContain('partners.faq.q1')
  })
})
