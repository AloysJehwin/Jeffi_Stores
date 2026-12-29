import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Guard: the first page a shopper sees already knows whether delivery is extra; without it the note beside the prices
// would only come with the refresh from /api/store-config, which has its own test.
const layout = readFileSync(join(__dirname, '..', '..', 'src', 'app-shell', 'RootLayout.tsx'), 'utf8')

describe('the server-rendered store config', () => {
  it('says whether delivery comes on top of the prices', () => {
    const start = layout.indexOf('const initialStoreConfig: StoreConfig = {')
    expect(start).toBeGreaterThan(-1)
    expect(layout.slice(start, layout.indexOf('\n  }\n', start))).toContain('\n    deliveryExtra,')
    // Read with the layout's other independent reads, before the config is built.
    expect(layout.slice(0, start)).toMatch(/\[[^\]]*\bdeliveryExtra\b[^\]]*\] = await Promise\.all\(\[[\s\S]*?deliveryIsExtra\(region\),/)
  })
})
