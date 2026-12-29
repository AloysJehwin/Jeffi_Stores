import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ q: vi.fn(), add: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/suppression', () => ({ pool: () => ({ query: m.q }), addSuppression: m.add }))

import { mailFeedback, stopIfFailing, stopReason } from '@controller/lib/ecom-campaigns/stop'

const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length })
const pausedWith = () => m.q.mock.calls.find(c => /SET status = 'paused'/.test(c[0]))?.[1]?.[1]

beforeEach(() => vi.resetAllMocks())

describe('when a campaign stops itself', () => {
  it('goes on with a few returned mails, stops at three of fifty, and at the first spam report', () => {
    expect(stopReason({ sent: 0, bounced: 0, complained: 0 })).toBeNull()
    expect(stopReason({ sent: 50, bounced: 2, complained: 0 })).toBeNull()
    expect(stopReason({ sent: 100, bounced: 5, complained: 0 })).toBeNull()
    expect(stopReason({ sent: 50, bounced: 3, complained: 0 })).toContain('3 of 50')
    expect(stopReason({ sent: 50, bounced: 0, complained: 1 })).toContain('spam')
    expect(stopReason({ sent: 2000, bounced: 0, complained: 2 })).toBeNull()
  })

  it("puts a dead address on the list and pauses its campaign, but leaves a store's own customers alone", async () => {
    m.q.mockResolvedValueOnce(rows([]))
    await mailFeedback('shopper@x.test', 'bounced')
    expect(m.add).not.toHaveBeenCalled()

    m.q.mockReset()
    m.q.mockResolvedValueOnce(rows([{}])).mockResolvedValueOnce(rows([{ campaign_id: 'c1' }])).mockResolvedValueOnce(rows([{ sent: 50, bounced: 3, complained: 0 }])).mockResolvedValue(rows([]))
    await mailFeedback(' Gone@X.test ', 'bounced')
    expect(m.add).toHaveBeenCalledWith('gone@x.test', 'bounced', 'ses')
    expect(pausedWith()).toContain('came back')
  })

  it('pauses after five failures in a row, not after a mixed run', async () => {
    m.q.mockResolvedValueOnce(rows([{ status: 'failed' }, { status: 'sent' }, { status: 'failed' }, { status: 'failed' }, { status: 'failed' }]))
    expect(await stopIfFailing('c1')).toBe(false)
    m.q.mockResolvedValueOnce(rows(Array(5).fill({ status: 'failed', reason: 'account paused' }))).mockResolvedValue(rows([]))
    expect(await stopIfFailing('c1')).toBe(true)
    expect(pausedWith()).toContain('account paused')
  })
})
