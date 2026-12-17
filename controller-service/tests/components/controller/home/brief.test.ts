// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { dayGroups, groupAttention, homeCards, urgent } from '@controller/components/controller/home/brief'

const item = (key: string, severity: 'critical' | 'warning' | 'info', count: number, href?: string) => ({ key, severity, count, href })

describe('controller Home brief', () => {
  it('groups the attention kinds, summing counts and keeping the worst tone', () => {
    const g = groupAttention([item('pending_approval', 'warning', 2), item('kyc_pending', 'warning', 3), item('failed_payment', 'critical', 1, '/billing/abc'), item('domain_failed', 'warning', 4)])
    expect(g).toEqual([
      { id: 'approvals', count: 5, tone: 'amber', path: '/approvals' },
      { id: 'payments', count: 1, tone: 'red', path: '/billing/abc' },
    ])
  })

  it('links a group with several items to its list page', () => {
    const g = groupAttention([item('store_down', 'critical', 2, '/store-status?tab=list')])
    expect(g[0].path).toBe('/store-status?tab=list')
    expect(groupAttention([item('wallet_low', 'info', 1), item('servers_grace', 'info', 1)])[0]).toMatchObject({ id: 'wallets', count: 2, tone: 'sky', path: '/billing?tab=list' })
  })

  it('orders worst first', () => {
    const g = groupAttention([item('wallet_low', 'info', 1), item('pending_approval', 'warning', 2), item('store_down', 'critical', 1)])
    expect(urgent(g).map(x => x.id)).toEqual(['down', 'approvals', 'wallets'])
    expect(dayGroups(g, 2).map(x => x.id)).toEqual(['down', 'approvals'])
  })

  it('builds up to four cards: what is waiting, then general questions', () => {
    const cards = homeCards(groupAttention([item('pending_approval', 'warning', 2), item('store_down', 'critical', 1)]))
    expect(cards.map(c => c.id)).toEqual(['down', 'approvals', 'week', 'ai'])
    expect(cards[0]).toMatchObject({ count: 1, tone: 'red', icon: 'ServerOff' })
    expect(cards[2]).toMatchObject({ count: null, tone: 'emerald' })
  })

  it('uses only general cards when nothing waits, with English prompts for the model', () => {
    const cards = homeCards([])
    expect(cards.map(c => c.id)).toEqual(['week', 'ai', 'attention', 'newStores'])
    expect(cards.every(c => /^[\x20-\x7e]+$/.test(c.prompt))).toBe(true)
  })

  it('shows at most four waiting cards', () => {
    const all = groupAttention([item('pending_approval', 'warning', 1), item('failed_payment', 'critical', 1), item('store_down', 'critical', 1), item('provisioning_stuck', 'warning', 1), item('wallet_low', 'info', 1)])
    expect(homeCards(all)).toHaveLength(4)
  })
})
