import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))

import { query, queryMany, queryOne } from '@/lib/shared/db'
import { checkBoxInput, createBox, deleteBox, listBoxes, updateBox } from '@/lib/packing/boxes'

const row = { id: 'b1', name: 'M', code: null, barcode: null, length_cm: '30.00', breadth_cm: '20', height_cm: '10', tare_grams: 120, max_weight_grams: null, cost: '12.5', is_active: true, sort_order: 0 }

describe('packaging boxes', () => {
  beforeEach(() => vi.clearAllMocks())

  it('validates sizes on create and only the sent fields on update', () => {
    expect(checkBoxInput({ name: 'M', lengthCm: 1, breadthCm: 1, heightCm: 1 }, true)).toBeNull()
    expect(checkBoxInput({ lengthCm: 1, breadthCm: 1, heightCm: 1 }, true)).toBe('Name required')
    expect(checkBoxInput({ name: 'M', lengthCm: 1, breadthCm: 1 }, true)).toMatch(/greater than 0/)
    expect(checkBoxInput({ heightCm: 0 }, false)).toMatch(/greater than 0/)
    expect(checkBoxInput({ name: 'x' }, false)).toBeNull()
    expect(checkBoxInput({ tareGrams: -1 }, false)).toMatch(/Tare/)
    expect(checkBoxInput({ maxWeightGrams: 0 }, false)).toMatch(/Max weight/)
  })

  it('lists boxes as numbers', async () => {
    vi.mocked(queryMany).mockResolvedValue([row])
    expect((await listBoxes({ activeOnly: true }))[0]).toMatchObject({ lengthCm: 30, tareGrams: 120, cost: 12.5, maxWeightGrams: null })
    expect(vi.mocked(queryMany).mock.calls[0][0]).toContain('WHERE b.is_active')
  })

  it('creates a box and refuses an invalid one', async () => {
    vi.mocked(queryOne).mockResolvedValue(row)
    expect((await createBox({ name: ' M ', lengthCm: 30, breadthCm: 20, heightCm: 10 })).id).toBe('b1')
    expect(vi.mocked(queryOne).mock.calls[0][1]![0]).toBe('M')
    await expect(createBox({ name: 'M' })).rejects.toMatchObject({ status: 400 })
  })

  it('updates only the fields sent', async () => {
    vi.mocked(queryOne).mockResolvedValue(row)
    await updateBox('b1', { isActive: false })
    const [sql, params] = vi.mocked(queryOne).mock.calls[0]
    expect(sql).toContain('is_active = $1')
    expect(params).toEqual([false, 'b1'])
    await expect(updateBox('b1', {})).rejects.toMatchObject({ status: 400 })
  })

  it('switches off a box that packages used and deletes an unused one', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ '?column?': 1 })
    vi.mocked(query).mockResolvedValue({ rowCount: 1 } as any)
    expect(await deleteBox('b1')).toBe('deactivated')
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    expect(await deleteBox('b1')).toBe('deleted')
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    vi.mocked(query).mockResolvedValue({ rowCount: 0 } as any)
    expect(await deleteBox('b1')).toBe('missing')
  })
})
