import { describe, it, expect, vi } from 'vitest'
import { render, screen, renderHook } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true, useHasScope: () => true }))

import { ChangesNote, NotReadyNote, useDraftBulkActions } from '@/components/admin/drafts/DraftPublish'

const row = (over: Record<string, unknown> = {}) =>
  ({ resourceType: 'brand', resourceId: 'b1', ref: 'b0', label: 'Bosch', editHref: '/x', typeLabel: 'Brand', writeScope: 'products', lock: null, updatedAt: '', isMine: false, canEdit: true, canClaim: false, canTakeOver: false, canDiscard: true, ...over }) as never

describe('DraftPublish', () => {
  it('counts the changed fields, in the plural form of the language', () => {
    render(<ChangesNote r={row({ changes: 1 })} />)
    expect(screen.getByText('1 change')).toBeInTheDocument()
  })

  it('says nothing for a row it can publish', () => {
    const { container } = render(<NotReadyNote r={row({ canPublish: true, publish: { path: '/p', method: 'POST' } })} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('names the editor where a held bill is finished', () => {
    render(<NotReadyNote r={row({ resourceType: 'cash_sale', publish: null })} />)
    expect(screen.getByText('Finished at the till, when it is paid.')).toBeInTheDocument()
  })

  it('discarding several leaves out what someone else holds and purchase orders, and the question says how many stay and why', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    showToast.mockClear()
    const done = vi.fn()
    const { result } = renderHook(() => useDraftBulkActions(done))
    const discard = result.current.find(a => a.key === 'delete')!
    const free = row({ resourceId: 'b1' })
    const mine = row({ resourceId: 'b2', isMine: true, lock: { ownerId: 'me', ownerCanEdit: true } })
    const held = row({ resourceId: 'b3', canDiscard: true, lock: { ownerId: 'a2', ownerName: 'Test Colleague', ownerCanEdit: true } })
    const gone = row({ resourceId: 'b4', lock: { ownerId: 'a3', ownerCanEdit: false } })
    const order = row({ resourceType: 'purchase_order', resourceId: 'po1' })
    const rows = [free, mine, held, gone, order]
    expect(typeof discard.confirm).toBe('function')
    const asked = (discard.confirm as (r: unknown[]) => string)(rows)
    expect(asked).toContain('Discard the ticked drafts?')
    expect(asked).toContain('1 draft stays: somebody else is editing it.')
    expect(asked).toContain('1 purchase order stays')
    await discard.onRun(rows as never)
    // A holder who can no longer edit does not keep the draft.
    expect(fetchMock.mock.calls.map(c => c[0])).toEqual(['/api/admin/draft-locks/brand/b1', '/api/admin/draft-locks/brand/b2', '/api/admin/draft-locks/brand/b4'])
    expect(JSON.stringify(showToast.mock.calls)).not.toContain('Not done')
    expect(done).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('asks the plain question when nothing is left out', () => {
    const { result } = renderHook(() => useDraftBulkActions(vi.fn()))
    const discard = result.current.find(a => a.key === 'delete')!
    expect((discard.confirm as (r: unknown[]) => string)([row()])).toBe('Discard the ticked drafts? Unpublished changes are lost and never-published items are deleted. This cannot be undone.')
  })

  it('offers Publish and a danger Discard for ticked rows', () => {
    const { result } = renderHook(() => useDraftBulkActions(vi.fn()))
    expect(result.current.map(a => [a.key, a.label, !!a.danger])).toEqual([['publish', 'Publish', false], ['delete', 'Discard', true]])
  })
})
