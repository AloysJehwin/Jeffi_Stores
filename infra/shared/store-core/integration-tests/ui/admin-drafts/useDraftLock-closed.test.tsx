// The editor's own Publish closes the draft and says so itself; the lock's "… published this draft" is for a
// draft somebody else closed.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const toast = { info: vi.fn(), warning: vi.fn(), success: vi.fn(), error: vi.fn() }
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => toast }))
vi.mock('@/lib/client/admin-events-client', async orig => ({ ...(await orig<any>()), subscribeLockEvents: () => () => {} }))

import { useDraftLock } from '@/hooks/useDraftLock'

const held = { lock: { ownerId: 'a1', ownerName: 'Asha', epoch: 1 }, draftExists: true, isMine: true, canEdit: true, canTakeOver: false, canDiscard: true } as any
const closedBy = (id: string, name: string) => ({
  lock: { ownerId: null, closedAt: '2026-12-26T06:00:00Z', closedById: id, closedByName: name, closedReason: 'published', epoch: 2 },
  draftExists: false, isMine: false, canEdit: false, canTakeOver: false, canDiscard: false, me: 'a1',
})

async function closeWith(state: object) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(state), { status: 200 })))
  const { result } = renderHook(() => useDraftLock({ resourceType: 'product', resourceId: 'p1', initial: held, presence: false }))
  await act(async () => {
    await result.current.refresh()
  })
}

describe('a closed draft', () => {
  beforeEach(() => vi.clearAllMocks())

  it('gives no second message when this admin published it', async () => {
    await closeWith(closedBy('a1', 'Jeffi Stores'))
    expect(toast.info).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('names the other admin who published it', async () => {
    await closeWith(closedBy('a2', 'Ravi'))
    expect(toast.info).toHaveBeenCalledTimes(1)
    expect(String(toast.info.mock.calls[0][0])).toContain('Ravi')
  })
})
