import { describe, it, expect } from 'vitest'
import { isTrackingParam } from '@/lib/edge/tracking-params'

describe('isTrackingParam', () => {
  const rows: Array<[string, boolean]> = [
    ['utm_source', true],
    ['utm_campaign', true],
    ['utm_id_2', true],
    ['fbclid', true],
    ['gclid', true],
    ['gbraid', true],
    ['wbraid', true],
    ['msclkid', true],
    ['utm_', false],
    ['UTM_SOURCE', false],
    ['xutm_source', false],
    ['utm_source=1', false],
    ['category', false],
    ['search', false],
    ['page', false],
    ['preview', false],
  ]
  it.each(rows)('%s -> %s', (key, expected) => {
    expect(isTrackingParam(key)).toBe(expected)
  })
})
