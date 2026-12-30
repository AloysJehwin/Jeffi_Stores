import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/admin/drive' }))
vi.mock('@/components/ui/PdfPreview', () => ({ default: () => <div /> }))
const confirmFn = vi.fn()
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => confirmFn, usePrompt: () => vi.fn() }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true, useHasScope: () => true }))
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast: (t: string, k: string) => (toast as any)[k]?.(t) }) }))

import GoogleDriveBrowser, { previewFileFor } from '@/components/admin/drive/google/GoogleDriveBrowser'
import GoogleFolderPicker from '@/components/admin/drive/google/GoogleFolderPicker'
import GoogleWorkspaceButton from '@/components/admin/drive/google/GoogleWorkspaceButton'
import { ConnectDialog, ReportDialog } from '@/components/admin/drive/google/dialogs'

const status = (o: any = {}) => ({ configured: true, connected: true, email: 'owner@store.test', features: { sheets: true, drive: true, docs: false }, canManage: true, ...o })
const item = (o: any = {}) => ({ id: 'g1', name: 'Price list', mimeType: 'application/pdf', isFolder: false, isNative: false, size: 10, modifiedAt: '2026-12-01T10:00:00Z', webViewLink: 'https://drive.google.com/file/d/g1', driveId: null, ...o })
const listing = { items: [item({ id: 'f1', name: 'Invoices', mimeType: 'application/vnd.google-apps.folder', isFolder: true, size: null }), item()], nextPageToken: null, sharedDrives: [{ id: 's1', name: 'Team drive' }] }
const fetchMock = vi.fn()
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

beforeEach(() => {
  vi.clearAllMocks()
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/disconnect')) return reply({ ok: true, revoked: true })
    if (url.includes('/files?')) return reply(listing)
    return reply(status())
  })
  vi.stubGlobal('fetch', fetchMock)
})

describe('Google Drive UI', () => {
  it('asks to connect before browsing', () => {
    render(<GoogleDriveBrowser status={status({ connected: false, features: { sheets: false, drive: false, docs: false } })} onImported={() => {}} />)
    expect(screen.getByRole('button', { name: 'Connect Google Drive' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists files and shared drives and offers Import for the ticked ones', async () => {
    render(<GoogleDriveBrowser status={status()} onImported={() => {}} />)
    expect(await screen.findByText('Price list')).toBeInTheDocument()
    expect(screen.getByText('Team drive')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Price list' }))
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument()
  })

  it('previews only types we can show', () => {
    expect(previewFileFor(item() as any)?.kind).toBe('pdf')
    expect(previewFileFor(item({ mimeType: 'application/zip' }) as any)).toBeNull()
  })

  it('picks a Google folder', async () => {
    const onPick = vi.fn(async () => {})
    render(<GoogleFolderPicker title="Save to Google Drive" verb="Save to" allowRoot onPick={onPick} onClose={() => {}} />)
    expect(await screen.findByText('Invoices')).toBeInTheDocument()
    expect(screen.queryByText('Price list')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save to “My Drive”' }))
    await waitFor(() => expect(onPick).toHaveBeenCalledWith('root', 'My Drive'))
  })

  it('shows the linked account and disconnects after a confirmation', async () => {
    confirmFn.mockResolvedValue(true)
    render(<GoogleWorkspaceButton />)
    fireEvent.click(await screen.findByRole('button', { name: /Google Workspace/ }))
    expect(screen.getByText('Connected as owner@store.test')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Disconnected'))
  })

  it('explains a permission before Google is asked, and reports what was skipped', () => {
    render(<ConnectDialog feature="docs" status={status()} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: 'Continue to Google' })).toBeInTheDocument()
    render(<ReportDialog report={{ title: 'Import', summary: '1 file', skipped: [{ name: 'big.bin', reason: 'Too large' }] }} onClose={() => {}} />)
    expect(screen.getByText('big.bin')).toBeInTheDocument()
  })
})
