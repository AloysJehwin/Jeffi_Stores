import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import SheetsExport from '@/components/admin/export/SheetsExport'
import { DEFAULT_BRANDING, type ExportOptions } from '@/lib/export/types'

const options: ExportOptions = { format: 'csv', scope: 'all', columns: ['a'], filters: {}, branding: { ...DEFAULT_BRANDING } }
const sheet = { spreadsheetId: 's1', title: 'Orders', url: 'https://docs.google.com/spreadsheets/d/s1/edit', rowCount: 3, refreshedAt: '2026-12-04T10:00:00Z' }
const fetchMock = vi.fn()
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const drive = { configured: true, connected: true, email: null, features: { sheets: true, drive: false, docs: false }, canManage: true }

beforeEach(() => {
  vi.clearAllMocks()
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/drive/google') return reply(drive)
    return reply(init?.method ? { sheet } : { sheet: null })
  })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('open', vi.fn(() => null))
})

describe('SheetsExport', () => {
  it('creates a sheet, then offers to refresh and open it', async () => {
    render(<SheetsExport exportKey="orders" options={options} context={{}} />)
    fireEvent.click(await screen.findByRole('button', { name: /Export to Google Sheets/ }))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    const sent = JSON.parse(String(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body))
    expect(sent).toMatchObject({ mode: 'new', options: { columns: ['a'] } })
    expect(await screen.findByRole('button', { name: /Refresh sheet/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Open sheet/ })).toHaveAttribute('href', sheet.url)
  })

  it('keeps the created sheet when the first load answers after the export', async () => {
    let answer = () => {}
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/admin/drive/google') return reply(drive)
      if (init?.method) return reply({ sheet })
      await new Promise<void>(r => (answer = r))
      return reply({ sheet: null })
    })
    render(<SheetsExport exportKey="orders" options={options} context={{}} />)
    fireEvent.click(await screen.findByRole('button', { name: /Export to Google Sheets/ }))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    await act(async () => answer())
    expect(screen.getByRole('button', { name: /Refresh sheet/ })).toBeInTheDocument()
  })
})
