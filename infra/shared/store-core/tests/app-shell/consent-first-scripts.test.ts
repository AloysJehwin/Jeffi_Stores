import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Guard: a store in Europe draws no Google script on the server (next/script writes a preload link to Google into
// the HTML); ConsentScript adds each one after the visitor's choice. Every other store keeps next/script as it was.

const ROOT = join(__dirname, '..', '..', '..', '..', '..')
const layout = readFileSync(join(ROOT, 'infra/shared/store-core/src/app-shell/RootLayout.tsx'), 'utf8')
const count = (re: RegExp) => layout.match(re)?.length ?? 0

describe('Google scripts in RootLayout', () => {
  it('decides by the store country, and loads no Google tag off the storefront host of a store in Europe', () => {
    expect(layout).toContain('const consentFirst = isEuropeanStore(region.country)')
    expect(layout).toContain('isVaultSubdomain || isEcomSubdomain || (consentFirst && !isStorefrontHost)')
  })

  it('draws gtag.js, Tag Manager and AdSense through ConsentScript in Europe, through next/script elsewhere', () => {
    expect(count(/<Script\b/g)).toBe(3)
    expect(count(/strategy="afterInteractive"/g)).toBe(3)
    expect(count(/<ConsentScript\b/g)).toBe(3)
    expect(count(/\(consentFirst \? \(/g)).toBe(3)
    expect(layout).toMatch(/<ConsentScript id="adsbygoogle" src=\{adsenseScriptSrc\(adClient!\)\} purpose="ads" crossOrigin \/>/)
  })

  it('asks AdSense for non-personalised ads in Europe only', () => {
    expect(layout).toContain('adsenseInitScript(consentFirst)')
  })
})
