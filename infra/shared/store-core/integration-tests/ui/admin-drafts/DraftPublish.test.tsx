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

  it('offers Publish and a danger Discard for ticked rows', () => {
    const { result } = renderHook(() => useDraftBulkActions(vi.fn()))
    expect(result.current.map(a => [a.key, a.label, !!a.danger])).toEqual([['publish', 'Publish', false], ['delete', 'Discard', true]])
  })
})
