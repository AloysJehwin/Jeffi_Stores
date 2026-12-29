import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { asMember } from '../../_support'
import { control, issue, json } from './_fixtures'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import IssueHeader from '@admin/app/(admin)/admin/tasks/_components/issue/IssueHeader'

const fetchMock = vi.fn()

describe('IssueHeader', () => {
  beforeEach(() => {
    showToast.mockReset()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows the parent and key, the full-page link in the panel, and copies the link', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const onClose = vi.fn()
    render(asMember(<IssueHeader ctl={control({ issue: issue({ parentKey: 'OPS-0' }) }) as any} variant="panel" onClose={onClose} />, ['tasks:write']))
    expect(screen.getByRole('link', { name: 'OPS-0' })).toHaveAttribute('href', '/admin/tasks/OPS-0')
    expect(screen.getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/admin/tasks/OPS-1')
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Link copied', 'success'))
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/admin/tasks/OPS-1`)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('watches the issue and adds me to the watchers', async () => {
    fetchMock.mockResolvedValue(json(true, { watching: true }))
    const ctl = control()
    render(asMember(<IssueHeader ctl={ctl as any} variant="page" />, ['tasks:write']))
    expect(screen.queryByRole('link', { name: 'Open full page' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Watch' }))
    await waitFor(() => expect(ctl.update).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/tasks/issues/i1/watch')
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')
    const next = (ctl.update as any).mock.calls[0][0](issue())
    expect(next.watchers).toEqual([{ id: 'u1', name: 'Asha' }])
  })

  it('deletes after a confirm; readers get no delete', async () => {
    fetchMock.mockResolvedValue(json(true, { ok: true }))
    const onDeleted = vi.fn()
    const { unmount } = render(asMember(<IssueHeader ctl={control() as any} variant="page" onDeleted={onDeleted} />, ['tasks:write']))
    fireEvent.click(screen.getByRole('button', { name: 'Delete issue' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete OPS-1?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE')
    expect(showToast).toHaveBeenCalledWith('OPS-1 deleted', 'success')
    unmount()
    render(asMember(<IssueHeader ctl={control({ canWrite: false }) as any} variant="page" />, ['tasks:read']))
    expect(screen.queryByRole('button', { name: 'Delete issue' })).not.toBeInTheDocument()
  })

  it('on its own page leaves the key to the page header, keeps the parent, and its icons fold together', () => {
    render(asMember(<IssueHeader ctl={control({ issue: issue({ parentKey: 'OPS-0' }) }) as any} variant="page" />, ['tasks:write']))
    expect(screen.queryByText('OPS-1')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'OPS-0' })).toBeInTheDocument()
    const corner = screen.getByRole('button', { name: 'Copy link' }).closest('.action-corner')!
    expect(corner).toContainElement(screen.getByRole('button', { name: 'Watch' }))
    expect(corner).toContainElement(screen.getByRole('button', { name: 'Delete issue' }))
  })
})
