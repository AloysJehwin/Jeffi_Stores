import { describe, it, expect } from 'vitest'
import { attentionItems } from '@controller/app/(controller)/controller/_components/console-text'

// Echoes the key and values, so the test sees what the catalog would be asked for.
const t = ((key: string, values?: Record<string, unknown>) => `${key}${values ? JSON.stringify(values) : ''}`) as never

describe('attentionItems', () => {
  it('words an item from the parts it was sent with', () => {
    const [item] = attentionItems(t, [{ key: 'storage_near_quota', severity: 'warning', title: 'x', sub: 'A, B, C and 2 more', count: 5, percent: 80, names: 'A, B, C', more: 2 }])
    expect(item.title).toBe('overview.attention.storageNearQuota{"count":5,"percent":80}')
    expect(item.sub).toBe('overview.attention.andMore{"names":"A, B, C","count":"2"}')
  })

  it('reads an item without parts back from its English', () => {
    const [item] = attentionItems(t, [{ key: 'wallet_low', severity: 'warning', title: '3 wallets below the minimum balance', sub: 'A, B, C' }])
    expect(item.title).toBe('overview.attention.walletLow{"count":3,"percent":""}')
    expect(item.sub).toBe('A, B, C')
  })

  it('shows an unknown kind as sent', () => {
    const [item] = attentionItems(t, [{ key: 'something_new', severity: 'info', title: 'Hello' }])
    expect(item.title).toBe('Hello')
  })
})
