import { describe, it, expect } from 'vitest'
import fs from 'node:fs'

// Site Controls: the examples in empty identity fields name jeffistores.in for an Indian store only.
describe('Site Controls examples', () => {
  it('give a store abroad its own address examples', () => {
    const src = fs.readFileSync('admin-service/src/app/(admin)/admin/settings/site-controls/page.tsx', 'utf8')
    const lines = src.split('\n').filter(l => l.includes('jeffistores.in'))
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(l, l.trim()).toMatch(/india \? '[^']*jeffistores\.in' : '[^']*yourstore\.com'/)
  })
})
