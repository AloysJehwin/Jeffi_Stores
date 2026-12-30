import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn() }))

import { query, queryOne } from '@/lib/shared/db'
import { DEFAULT_SETTINGS, getPackingSettings, normalizeSettings, savePackingSettings } from '@/lib/packing/settings'

describe('packing settings', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps only known keys of the right type', () => {
    const s = normalizeSettings({ requireBox: false, requireWeight: 'yes', weightTolerancePct: 400, junk: 1, autoBookOnSeal: true })
    expect(s).toEqual({ ...DEFAULT_SETTINGS, requireBox: false, autoBookOnSeal: true })
  })

  it('accepts a tolerance between 0 and 100', () => {
    expect(normalizeSettings({ weightTolerancePct: 5 }).weightTolerancePct).toBe(5)
    expect(normalizeSettings({ weightTolerancePct: -1 }).weightTolerancePct).toBe(15)
  })

  it('reads stored JSON, a JSON string, or the defaults', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ value: { requireBox: false } })
    expect((await getPackingSettings()).requireBox).toBe(false)
    vi.mocked(queryOne).mockResolvedValueOnce({ value: '{"scanEachUnit":true}' })
    expect((await getPackingSettings()).scanEachUnit).toBe(true)
    vi.mocked(queryOne).mockResolvedValueOnce({ value: '{bad' })
    expect(await getPackingSettings()).toEqual(DEFAULT_SETTINGS)
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    expect(await getPackingSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('merges a patch over what is stored and upserts it', async () => {
    vi.mocked(queryOne).mockResolvedValue({ value: { requireWeight: false } })
    const saved = await savePackingSettings({ requireBox: false })
    expect(saved).toEqual({ ...DEFAULT_SETTINGS, requireWeight: false, requireBox: false })
    const [sql, params] = vi.mocked(query).mock.calls[0]
    expect(sql).toContain('ON CONFLICT (key)')
    expect(params![0]).toBe('packing_station')
    expect(JSON.parse(params![1] as string).requireBox).toBe(false)
  })
})
