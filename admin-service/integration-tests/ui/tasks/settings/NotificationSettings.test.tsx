import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, disabled }: any) => (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import NotificationSettings from '@admin/app/(admin)/admin/tasks/_components/settings/NotificationSettings'

const json = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body })
const prefs = (over: Record<string, unknown> = {}) => ({ emailAssign: true, emailMention: true, emailComment: true, emailStatus: false, emailDue: true, digest: true, digestHour: 9, dashboard: {}, board: {}, ...over })
const fetchMock = vi.fn()
const patches = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH').map(([, init]) => JSON.parse(init.body))

describe('NotificationSettings', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => json(true, prefs()))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows each email switch as saved and saves one change at a time', async () => {
    render(<NotificationSettings />)
    expect(await screen.findByRole('switch', { name: 'Assigned to me' })).toBeChecked()
    const status = screen.getByRole('switch', { name: 'Status changes' })
    expect(status).not.toBeChecked()
    fireEvent.click(status)
    expect(status).toBeChecked()
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Saved', 'success'))
    expect(patches()).toEqual([{ emailStatus: true }])
  })

  it('puts a switch back and says why when saving fails', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'PATCH' ? json(false, { error: 'Not allowed' }) : json(true, prefs())))
    render(<NotificationSettings />)
    const mentions = await screen.findByRole('switch', { name: 'Mentions' })
    fireEvent.click(mentions)
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Not allowed', 'error'))
    expect(mentions).toBeChecked()
  })

  it('picks the digest hour, which waits while the digest is off', async () => {
    render(<NotificationSettings />)
    const hour = await screen.findByRole('combobox', { name: 'Send the digest at (IST)' })
    expect(hour).toHaveValue('9')
    fireEvent.change(hour, { target: { value: '18' } })
    await waitFor(() => expect(patches()).toEqual([{ digestHour: 18 }]))
    fireEvent.click(screen.getByRole('switch', { name: 'Daily digest' }))
    expect(hour).toBeDisabled()
  })

  it('offers a retry when the settings fail to load', async () => {
    fetchMock.mockResolvedValueOnce(json(false, { error: 'Down' }))
    render(<NotificationSettings />)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('switch', { name: 'Comments' })).toBeInTheDocument()
  })
})
