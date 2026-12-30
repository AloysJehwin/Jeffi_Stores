import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Guard: the store config a store's page renders into the browser carries no phone number, whatever the store's country.
// A store in the EU prints its number on its legal pages only; /api/store-config is covered by its own route test.

const ROOT = join(__dirname, '..', '..', '..', '..', '..')
const layout = readFileSync(join(ROOT, 'infra/shared/store-core/src/app-shell/RootLayout.tsx'), 'utf8')

function identityBlock(src: string): string {
  const config = src.indexOf('const initialStoreConfig: StoreConfig = {')
  const start = src.indexOf('identity: {', config)
  expect(config).toBeGreaterThan(-1)
  expect(start).toBeGreaterThan(config)
  return src.slice(start, src.indexOf('}', start))
}

describe('the server-rendered store config', () => {
  it('blanks the phone number for the storefront and business apps', () => {
    expect(layout).toContain("const storeApp = app === 'storefront' || app === 'business'")
    expect(identityBlock(layout)).toContain("phone: storeApp ? '' : c.identity.phone,")
  })

  it('does not let the store’s country bring it back', () => {
    expect(identityBlock(layout)).not.toMatch(/region|isEu|legalPhone|europe/i)
  })
})
