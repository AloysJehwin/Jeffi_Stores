import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

import AdminCertificatesDialog, { certState, type MemberCert } from '@/components/admin/AdminCertificatesDialog'

const laptop: MemberCert = {
  id: 'c1',
  label: 'Laptop',
  serial_number: 'aa01',
  issued_at: '2026-11-01T00:00:00Z',
  expires_at: '2099-11-01T00:00:00Z',
  is_revoked: false,
  downloaded_at: '2026-11-02T00:00:00Z',
}
const phone: MemberCert = { ...laptop, id: 'c2', label: 'Phone', serial_number: 'aa02', downloaded_at: null }
const old: MemberCert = { ...laptop, id: 'c0', label: null, serial_number: 'aa00', is_revoked: true, revoked_at: '2026-10-01T00:00:00Z' }

describe('AdminCertificatesDialog', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  beforeEach(() => {
    vi.clearAllMocks()
    fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
  })

  const mount = (props: Partial<React.ComponentProps<typeof AdminCertificatesDialog>> = {}) =>
    render(<AdminCertificatesDialog open onClose={() => {}} adminId="a2" name="Ravi K" owner={false} active certificates={[phone, laptop, old]} {...props} />)

  it('lists each device with its state; only live ones can be revoked', () => {
    mount()
    const items = screen.getAllByRole('listitem')
    expect(within(items[0]).getByText('Phone')).toBeInTheDocument()
    expect(within(items[0]).getByText('Pending Download')).toBeInTheDocument()
    expect(within(items[1]).getByText('Laptop')).toBeInTheDocument()
    expect(within(items[1]).getByText('Active')).toBeInTheDocument()
    expect(within(items[2]).getByText('Unnamed device')).toBeInTheDocument()
    expect(within(items[2]).getByText('Revoked')).toBeInTheDocument()
    expect(screen.getAllByTitle('Revoke this certificate')).toHaveLength(2)
  })

  it('revoking asks first, then DELETEs that one certificate', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke the Phone certificate' }))
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/users/a2/certificates/c2', { method: 'DELETE' })
  })

  it('issues another certificate for a named device', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ emailSent: true, portalUrl: 'https://certificate.example', certificate: { label: 'Tablet' } }) })
    mount()
    const issue = screen.getByRole('button', { name: 'Issue certificate' })
    expect(issue).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Device'), { target: { value: 'Tablet' } })
    fireEvent.click(issue)
    expect(await screen.findByText(/Certificate for Tablet issued/)).toBeInTheDocument()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/admin/users/a2/certificates')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ label: 'Tablet' })
    expect(refresh).toHaveBeenCalled()
  })

  it('shows the API error', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Limit reached' }) })
    mount()
    fireEvent.change(screen.getByLabelText('Device'), { target: { value: 'Tablet' } })
    fireEvent.click(screen.getByRole('button', { name: 'Issue certificate' }))
    expect(await screen.findByText('Limit reached')).toBeInTheDocument()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('offers no issue form for an inactive member', () => {
    mount({ active: false, certificates: [] })
    expect(screen.getByText('No certificate yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Issue certificate' })).toBeNull()
  })

  it('counts an owner’s certificate as active before any download', () => {
    expect(certState(phone, false)).toBe('pending')
    expect(certState(phone, true)).toBe('active')
    expect(certState({ ...phone, expires_at: '2000-01-01T00:00:00Z' }, true)).toBe('expired')
  })
})
