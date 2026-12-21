import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { asMember } from '../../_support'
import { card, control, issue, json } from './_fixtures'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import SubtasksSection from '@admin/app/(admin)/admin/tasks/_components/issue/SubtasksSection'
import LinksSection from '@admin/app/(admin)/admin/tasks/_components/issue/LinksSection'
import RecordsSection from '@admin/app/(admin)/admin/tasks/_components/issue/RecordsSection'
import AttachmentsSection from '@admin/app/(admin)/admin/tasks/_components/issue/AttachmentsSection'

const fetchMock = vi.fn()
const sent = (part: string, method: string) => fetchMock.mock.calls.filter(([u, i]) => String(u).includes(part) && i?.method === method)

beforeEach(() => {
  showToast.mockReset()
  fetchMock.mockReset()
  fetchMock.mockResolvedValue(json(true, {}))
  vi.stubGlobal('fetch', fetchMock)
})

describe('SubtasksSection', () => {
  it('shows progress and adds a sub-task inline', async () => {
    fetchMock.mockResolvedValue(json(true, { issue: card({ id: 'k9', key: 'OPS-9', title: 'Seal boxes' }) }))
    const ctl = control({ issue: issue({ children: [card(), card({ id: 'k2', key: 'OPS-3', title: 'Weigh', statusId: 'done', statusCategory: 'done' })] }) })
    render(asMember(<SubtasksSection ctl={ctl as any} />, ['tasks:write']))
    expect(screen.getByText('1 of 2 done')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add a sub-task' }))
    const field = screen.getByRole('textbox', { name: 'What needs doing?' })
    fireEvent.change(field, { target: { value: ' Seal boxes ' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(ctl.update).toHaveBeenCalled())
    expect(JSON.parse(sent('/api/admin/tasks', 'POST')[0][1].body)).toEqual({ projectId: 'p1', parentId: 'i1', type: 'subtask', title: 'Seal boxes' })
  })

  it('is hidden from a reader when there are none', () => {
    const { container } = render(asMember(<SubtasksSection ctl={control({ canWrite: false }) as any} />, ['tasks:read']))
    expect(container).toBeEmptyDOMElement()
  })
})

describe('LinksSection', () => {
  const link = { id: 'l1', kind: 'blocks', direction: 'inward', issue: { id: 'x', key: 'OPS-7', title: 'Restock tape', type: 'task', statusCategory: 'todo', priority: 'high' } }

  it('groups links by relation and adds one by search', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (String(url).startsWith('/api/admin/tasks/search')) return json(true, { issues: [card({ id: 'z', key: 'OPS-8', title: 'Order boxes' })] })
      if (init?.method === 'POST') return json(true, { link: { id: 'l2', kind: 'relates', direction: 'outward', issue: { id: 'z', key: 'OPS-8', title: 'Order boxes', type: 'task', statusCategory: 'todo', priority: 'low' } } })
      return json(true, {})
    })
    const ctl = control({ issue: issue({ links: [link] }) })
    render(asMember(<LinksSection ctl={ctl as any} />, ['tasks:write']))
    expect(screen.getByText('Is blocked by')).toBeInTheDocument()
    expect(screen.getByText('Restock tape')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Link an issue' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Relation' }), { target: { value: 'relates.outward' } })
    const box = screen.getByRole('combobox', { name: 'Find an issue by key or title' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'boxes' } })
    fireEvent.click(await screen.findByRole('option', { name: /OPS-8/ }))
    await waitFor(() => expect(sent('/links', 'POST')).toHaveLength(1))
    expect(JSON.parse(sent('/links', 'POST')[0][1].body)).toEqual({ kind: 'relates', toRef: 'OPS-8', direction: 'outward' })
    fireEvent.click(screen.getByRole('button', { name: 'Remove link to OPS-7' }))
    await waitFor(() => expect(sent('/api/admin/tasks/links/l1', 'DELETE')).toHaveLength(1))
  })
})

describe('RecordsSection', () => {
  it('links a record found by search and reloads; unlinks one', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).startsWith('/api/admin/tasks/records/search')) return json(true, { hits: [{ kind: 'order', id: 'o1', title: 'ORD-1001', subtitle: null }, { kind: 'task', id: 't9', title: 'skip', subtitle: null }] })
      return json(true, {})
    })
    const ctl = control({ issue: issue({ records: [{ kind: 'invoice', id: 'v1', label: 'INV-7', href: '/admin/invoices/v1' }] }) })
    render(asMember(<RecordsSection ctl={ctl as any} />, ['tasks:write']))
    expect(screen.getByRole('link', { name: 'INV-7' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Link a store record' }))
    const box = screen.getByRole('combobox', { name: 'Find an order, invoice, product…' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: 'ORD' } })
    fireEvent.click(await screen.findByRole('option', { name: /ORD-1001/ }))
    expect(screen.queryByRole('option', { name: /skip/ })).not.toBeInTheDocument()
    await waitFor(() => expect(ctl.reload).toHaveBeenCalled())
    expect(JSON.parse(sent('/records', 'POST')[0][1].body)).toEqual({ kind: 'order', id: 'o1' })
    fireEvent.click(screen.getByRole('button', { name: 'Unlink INV-7' }))
    await waitFor(() => expect(sent('/records?kind=invoice&id=v1', 'DELETE')).toHaveLength(1))
  })
})

describe('AttachmentsSection', () => {
  it('lists files, uploads one and deletes after an inline confirm', async () => {
    fetchMock.mockImplementation(async (url: string, init?: any) => {
      if (init?.method === 'POST') return json(true, { attachment: { id: 'f2', name: 'label.pdf', contentType: 'application/pdf', sizeBytes: 2048, uploadedBy: null, commentId: null, createdAt: '2026-06-02T00:00:00Z' } })
      if (String(url).endsWith('/attachments')) return json(true, { attachments: [{ id: 'f1', name: 'invoice.png', contentType: 'image/png', sizeBytes: 512, uploadedBy: { id: 'u2', name: 'Ravi' }, commentId: null, createdAt: '2026-06-01T00:00:00Z' }] })
      return json(true, {})
    })
    render(asMember(<AttachmentsSection ctl={control() as any} />, ['tasks:write']))
    expect(await screen.findByRole('link', { name: 'invoice.png' })).toHaveAttribute('href', '/api/admin/tasks/attachments/f1')
    fireEvent.change(screen.getByLabelText('Attach a file'), { target: { files: [new File(['x'], 'label.pdf', { type: 'application/pdf' })] } })
    expect(await screen.findByRole('link', { name: 'label.pdf' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete invoice.png' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sent('/api/admin/tasks/attachments/f1', 'DELETE')).toHaveLength(1))
    expect(screen.queryByText('invoice.png')).not.toBeInTheDocument()
  })

  it('refuses a file over 25 MB without uploading', async () => {
    fetchMock.mockResolvedValue(json(true, { attachments: [] }))
    render(asMember(<AttachmentsSection ctl={control() as any} />, ['tasks:write']))
    await screen.findByText('No files attached.')
    const big = new File(['x'], 'big.mov')
    Object.defineProperty(big, 'size', { value: 26 * 1024 * 1024 })
    fireEvent.change(screen.getByLabelText('Attach a file'), { target: { files: [big] } })
    expect(showToast).toHaveBeenCalledWith('A file can be up to 25 MB.', 'error')
    expect(sent('/attachments', 'POST')).toHaveLength(0)
  })
})
