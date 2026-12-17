import { describe, it, expect, vi } from 'vitest'

vi.mock('next-intl/server', () => ({ getLocale: async () => 'en', getTranslations: async () => (key: string) => key }))
vi.mock('@controller/lib/ecom/seo', () => ({
  ecomMetadata: async (o: { path: string }) => ({ alternates: { canonical: o.path } }),
  ecomOrigin: async () => 'https://ecom.example',
  faqLd: () => ({}),
  toolLd: () => ({}),
}))
vi.mock('@controller/app/(ecom)/ecom/EcomFooter', () => ({ default: () => null }))

import Hub, { generateMetadata as hubMeta } from '@controller/app/(ecom)/ecom/tools/page'
import Gst, { generateMetadata as gstMeta } from '@controller/app/(ecom)/ecom/tools/gst-calculator/page'
import Invoice from '@controller/app/(ecom)/ecom/tools/gst-invoice-generator/page'
import Margin from '@controller/app/(ecom)/ecom/tools/profit-margin-calculator/page'
import Qr from '@controller/app/(ecom)/ecom/tools/upi-qr-code-generator/page'
import Policy from '@controller/app/(ecom)/ecom/tools/store-policy-generator/page'
import { toolMetadata } from '@controller/app/(ecom)/ecom/tools/ToolShell'
import { TOOLS } from '@controller/app/(ecom)/ecom/tools/registry'

describe('free tools pages', () => {
  it('exports a page for the hub and each tool', () => {
    for (const p of [Hub, Gst, Invoice, Margin, Qr, Policy]) expect(typeof p).toBe('function')
    expect(TOOLS).toHaveLength(5)
  })

  it('sets the canonical path of each page', async () => {
    expect((await hubMeta()).alternates?.canonical).toBe('/tools')
    expect((await gstMeta()).alternates?.canonical).toBe('/tools/gst-calculator')
    expect((await toolMetadata('qr')).alternates?.canonical).toBe('/tools/upi-qr-code-generator')
  })
})
