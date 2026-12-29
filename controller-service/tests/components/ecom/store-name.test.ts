import { describe, expect, it } from 'vitest'
import { STORE_NAME_MAX, storeSlug, typedStoreName } from '@controller/app/(ecom)/ecom/_ui/store-name'

describe('storeSlug', () => {
  it('makes the address label the setup wizard makes', () => {
    expect(storeSlug('Café Asha')).toBe('cafe-asha')
    expect(storeSlug('  Asha & Sons!! ')).toBe('asha-sons')
    expect(storeSlug('आशा')).toBe('')
    expect(storeSlug('a'.repeat(80))).toHaveLength(63)
  })
})

describe('typedStoreName', () => {
  it('tidies what was typed and refuses what is not a name', () => {
    expect(typedStoreName('  Asha \t Handlooms\n')).toBe('Asha Handlooms')
    expect(typedStoreName('आशा हैंडलूम्स')).toBe('आशा हैंडलूम्स')
    expect(typedStoreName('x'.repeat(200))).toHaveLength(STORE_NAME_MAX)
    expect(typedStoreName('   ')).toBeNull()
    expect(typedStoreName(['Asha'])).toBeNull()
    expect(typedStoreName(undefined)).toBeNull()
  })
})
