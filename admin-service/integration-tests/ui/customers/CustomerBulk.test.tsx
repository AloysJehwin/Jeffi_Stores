import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'

const showToast = vi.fn()
const refresh = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), usePathname: () => '/admin/customers', useSearchParams: () => new URLSearchParams() }))

import { useCustomerBulk } from '@admin/app/(admin)/admin/customers/_components/CustomerBulk'

let bulk: ReturnType<typeof useCustomerBulk>
function Harness() {
  bulk = useCustomerBulk()
  return bulk.dialog
}

const rows = [{ id: 'u1' }, { id: 'u2' }]
const run = (key: string) => act(async () => { await bulk.actions.find(a => a.key === key)!.onRun(rows) })
const fetchMock = vi.fn()

describe('useCustomerBulk', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ updated: 2 }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('confirms before changing accounts and needs customers:write for every action', () => {
    render(<Harness />)
    expect(bulk.actions.every(a => a.scope === 'customers:write')).toBe(true)
    expect(bulk.actions.find(a => a.key === 'deactivate')?.confirm).toBeTruthy()
  })

  it('posts the selected customers', async () => {
    render(<Harness />)
    await run('deactivate')
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ action: 'deactivate', ids: ['u1', 'u2'] })
    expect(showToast).toHaveBeenCalledWith('2 customers updated', 'success')
    expect(refresh).toHaveBeenCalled()
  })

  it('asks for the tag first', async () => {
    render(<Harness />)
    await run('add_tag')
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Tag'), { target: { value: 'vip' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ action: 'add_tag', ids: ['u1', 'u2'], tag: 'vip' })
  })
})
