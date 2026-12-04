import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const toastResult = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/admin/kit', () => ({ useActionToast: () => ({ result: toastResult }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite }))
const apiMock = vi.fn()
vi.mock('@/components/admin/channels/ui', () => ({
  api: (...a: any[]) => apiMock(...a),
  btnGhost: '',
  btnPrimary: '',
  inputCls: '',
  when: (v: string | null) => v ?? '-',
  Badge: ({ children }: any) => <span>{children}</span>,
  Section: ({ title, children }: any) => <section><h3>{title}</h3>{children}</section>,
  Table: ({ rows, cols, empty }: any) =>
    rows.length ? (
      <table><tbody>{rows.map((r: any, i: number) => <tr key={i}>{cols.map((c: any) => <td key={c.key}>{c.render(r)}</td>)}</tr>)}</tbody></table>
    ) : (
      <p>{empty}</p>
    ),
}))

import Creators from '@admin/app/(admin)/admin/social-posts/Creators'

const section = (o: any = {}) => ({ connected: true, missingScopes: [], posts: [], permissions: [], ...o })
const overview = (o: any = {}) => ({ instagram: section({ extra: { creators: [] } }), facebook: section(), ...o })

beforeEach(() => {
  vi.resetAllMocks()
  canWrite = true
})

describe('Creators', () => {
  it('shows clear empty states for a new brand', async () => {
    apiMock.mockResolvedValueOnce({ ok: true, data: overview() })
    render(<Creators />)
    expect(await screen.findByText(/No approved creators yet/)).toBeTruthy()
    expect(screen.getByText(/No creator posts have tagged your brand/)).toBeTruthy()
    expect(screen.getAllByText(/No partnership-ad permissions yet/).length).toBe(2)
  })

  it('asks to reconnect when a permission is missing', async () => {
    apiMock.mockResolvedValueOnce({ ok: true, data: overview({ facebook: section({ missingScopes: ['facebook_branded_content_ads_brand'] }) }) })
    render(<Creators />)
    expect((await screen.findAllByText(/Reconnect Facebook in Accounts to allow facebook_branded_content_ads_brand/)).length).toBeGreaterThan(0)
  })

  it('adds a creator by username and reloads', async () => {
    apiMock.mockResolvedValueOnce({ ok: true, data: overview() }).mockResolvedValueOnce({ ok: true, data: { message: 'added' } }).mockResolvedValueOnce({ ok: true, data: overview() })
    render(<Creators />)
    fireEvent.change(await screen.findByLabelText('Instagram username'), { target: { value: 'maker' } })
    fireEvent.click(screen.getByText('Add creator'))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/admin/social/creators', { method: 'POST', json: { network: 'instagram', action: 'approve', username: 'maker' } }))
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(3))
  })

  it('lists creators and revokes a permission; read-only users get no controls', async () => {
    const data = overview({
      instagram: section({ extra: { creators: [{ id: '9', username: 'maker' }] }, permissions: [{ id: 'p1', creatorId: '9', creator: 'maker', status: 'APPROVED' }] }),
    })
    apiMock.mockResolvedValue({ ok: true, data })
    const { unmount } = render(<Creators />)
    expect(await screen.findAllByText('@maker')).toHaveLength(2)
    fireEvent.click(screen.getByLabelText('Revoke'))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/admin/social/creators', { method: 'POST', json: { network: 'instagram', action: 'revoke_ad_permission', creatorId: '9' } }))
    unmount()
    canWrite = false
    render(<Creators />)
    await screen.findAllByText('@maker')
    expect(screen.queryByLabelText('Revoke')).toBeNull()
    expect(screen.queryByText('Add creator')).toBeNull()
  })
})
