// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ TOOL_NAMES: [] }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ istDayStart: () => new Date('2026-12-01T18:30:00Z') }))

import { cleanGraph } from '@controller/lib/outreach/workflows/store'

describe('cleanGraph sticky notes (WP3.3)', () => {
  it('keeps notes, bounded: 100 of them, 4000 characters each, sizes capped', () => {
    const notes = Array.from({ length: 150 }, (_, i) => ({ id: `n${i}`, text: 'x'.repeat(5000), color: 'blue', position: { x: i, y: 'bad' }, size: { width: 99999, height: 50 } }))
    const c = cleanGraph({ nodes: [], edges: [], notes })
    expect(c.notes).toHaveLength(100)
    expect(c.notes![0].text).toHaveLength(4000)
    expect(c.notes![0].position).toEqual({ x: 0, y: 0 })
    expect(c.notes![0].size).toEqual({ width: 2000, height: 50 })
    expect(c.notes![0].color).toBe('blue')
  })

  it('drops notes without an id and omits the key when there are none', () => {
    expect(cleanGraph({ nodes: [], edges: [], notes: [{ text: 'no id', position: { x: 1, y: 1 } }] })).not.toHaveProperty('notes')
    expect(cleanGraph({ nodes: [], edges: [], notes: [] })).not.toHaveProperty('notes')
    expect(cleanGraph({ nodes: [], edges: [] })).not.toHaveProperty('notes')
    expect(cleanGraph({ nodes: [], edges: [], notes: 'bad' })).not.toHaveProperty('notes')
  })
})
