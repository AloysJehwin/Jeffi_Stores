import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryOne: vi.fn(), flags: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: m.queryOne, withTransaction: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: m.flags }))

import { channelStockMode } from '@/lib/channels/channel-stock'

beforeEach(() => {
  m.queryOne.mockReset().mockResolvedValue(null)
  m.flags.mockReset().mockResolvedValue({ inventoryValidationEnabled: true })
})

describe('where a sales channel gets its stock number from', () => {
  it('follows the switch in Site Controls, and a plan without stock has none to follow', async () => {
    expect(await channelStockMode()).toBe('inventory')
    m.queryOne.mockResolvedValue({ value: 'true' })
    expect(await channelStockMode()).toBe('inventory')
    m.flags.mockResolvedValue({ inventoryValidationEnabled: false })
    expect(await channelStockMode()).toBe('own')
    m.queryOne.mockResolvedValue({ value: 'false' })
    m.flags.mockResolvedValue({ inventoryValidationEnabled: true })
    expect(await channelStockMode()).toBe('own')
  })

  it('stops the run when the switch cannot be read: "on" would send the inventory over typed numbers', async () => {
    m.queryOne.mockRejectedValue(new Error('connection lost'))
    await expect(channelStockMode()).rejects.toThrow('connection lost')
  })
})
