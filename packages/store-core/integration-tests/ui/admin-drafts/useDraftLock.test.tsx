import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const toast = { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() }
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
let event: (frame: any) => void = () => {}
vi.mock('@/lib/client/admin-events-client', () => ({
  subscribeLockEvents: (_type: string, _id: string, on: typeof event) => {
    event = on
    return () => {}
  },
}))

import { useDraftLock } from '@/hooks/useDraftLock'

const held: any = { resourceType: 'product', resourceId: 'd1', ownerId: 'me', ownerName: 'Asha', epoch: 1, via: 'start', closedAt: null, closedReason: null, closedById: null, closedByName: null }
const mine: any = { lock: held, draftExists: true, isMine: true, canEdit: true, canTakeOver: false, canDiscard: true }
const fetchMock = vi.fn()

/** The draft this tab holds is closed; the page hears of it and reads the lock again. */
async function closed(by: { closedById: string | null; closedByName: string | null }, closedReason = 'published') {
  const onLost = vi.fn()
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ ...mine, isMine: false, canEdit: false, me: 'me', viewers: [], lock: { ...held, closedAt: '2026-12-26T04:30:00Z', closedReason, ...by } }),
  })
  const { result } = renderHook(() => useDraftLock({ resourceType: 'product', resourceId: 'd1', initial: mine, presence: false, onLost }))
  act(() => event({ type: 'closed' }))
  await waitFor(() => expect(result.current.closed).toBe(true))
  expect(onLost).toHaveBeenCalledTimes(1)
}

beforeEach(() => {
  Object.values(toast).forEach(f => f.mockClear())
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('useDraftLock: the draft is closed', () => {
  it('says nothing more to the one who published or discarded it', async () => {
    await closed({ closedById: 'me', closedByName: 'Asha' })
    await closed({ closedById: 'me', closedByName: 'Asha' }, 'discarded')
    expect(toast.info).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('tells the others who did it', async () => {
    await closed({ closedById: 'a2', closedByName: 'Ravi' })
    expect(toast.info).toHaveBeenLastCalledWith('Ravi published this draft')
    await closed({ closedById: null, closedByName: null }, 'discarded')
    expect(toast.info).toHaveBeenLastCalledWith('Someone discarded this draft')
  })
})
