import { describe, it, expect, vi } from 'vitest'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))

import EcomNotFound, { generateMetadata } from '@controller/app/(ecom)/ecom/not-found'
import MissingPage from '@controller/app/(ecom)/ecom/[...missing]/page'
import { APP_TOOLS, INDIA_ONLY, TOOLS, isIndiaTool, toolsForApp } from '@controller/app/(ecom)/ecom/tools/registry'
import { findApp } from '@controller/app/(ecom)/ecom/apps'

describe('ecom not-found', () => {
  it('carries its own title and stays out of search', async () => {
    expect(await generateMetadata()).toEqual({ title: 'notFound.title', robots: { index: false, follow: true } })
  })

  it('links home, the store sign-up and every free tool', async () => {
    const page = JSON.stringify(await EcomNotFound())
    expect(page).toContain('notFound.home')
    expect(page).toContain('/signup')
    for (const x of TOOLS) expect(page).toContain(`/tools/${x.slug}`)
  })

  it('keeps every tool link and marks the India-only ones, which visitors elsewhere do not see', async () => {
    const page = JSON.stringify(await EcomNotFound())
    // three tools and selling on marketplaces
    expect(page.split(INDIA_ONLY).length - 1).toBe(4)
    expect(TOOLS.filter(x => isIndiaTool(x.key)).map(x => x.key)).toEqual(['gst', 'invoice', 'qr'])
  })

  it('an unknown address is a 404', () => {
    expect(() => MissingPage()).toThrow()
  })
})

describe('related free tools', () => {
  it('maps real app pages to real tools', () => {
    for (const slug of Object.keys(APP_TOOLS)) expect(findApp(slug)).toBeTruthy()
    expect(toolsForApp('gst').map(x => x.slug)).toEqual(['gst-calculator', 'gst-invoice-generator'])
    expect(toolsForApp('orders')).toEqual([])
  })
})
