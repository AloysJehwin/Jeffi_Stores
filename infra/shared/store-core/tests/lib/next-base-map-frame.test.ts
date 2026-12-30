import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'

// Google's map is framed only by the apps that draw Showcase pages: the site itself and the builder's preview.

const frameSrc = async (app: string) => {
  const { baseConfig } = createRequire(import.meta.url)('../../next.base.js')
  const rules = await baseConfig({ app }).headers()
  const csp: string = rules[0].headers.find((h: { key: string }) => h.key === 'Content-Security-Policy').value
  return csp.split('; ').find(d => d.startsWith('frame-src '))!.split(' ')
}

describe("the frame rule for a Showcase page's map", () => {
  it('lets the Showcase app and the builder frame Google Maps, and no store app', async () => {
    for (const app of ['showcase', 'controller']) expect(await frameSrc(app), app).toContain('https://www.google.com/maps')
    for (const app of ['storefront', 'admin', 'business']) expect(await frameSrc(app), app).not.toContain('https://www.google.com/maps')
  })
})
