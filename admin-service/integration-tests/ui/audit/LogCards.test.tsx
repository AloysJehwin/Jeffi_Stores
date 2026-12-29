import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ListColumnsProvider } from '@/components/admin/kit/own-columns'
import {
  MailLogLines,
  MessageLogList,
  useMailDetails,
  useMessageDetails,
  type MailLogRow,
  type MessageLogRow,
} from '@admin/app/(admin)/admin/audit/LogCards'

const sms = (over: Partial<MessageLogRow> = {}): MessageLogRow => ({
  id: 'm1',
  channel: 'sms',
  to_number: '+910000000001',
  from_number: 'JEFFIS',
  body: 'Your order has shipped',
  kind: null,
  status: 'failed',
  error: 'Number unreachable',
  provider_sid: null,
  sent_at: '2026-06-14T12:00:00Z',
  ...over,
})
const mail: MailLogRow = {
  id: 'e1',
  email: 'buyer@x.test',
  from_email: 'store@x.test',
  cc: null,
  bcc: null,
  subject: 'Order confirmed',
  template_name: 'order_confirmed',
  kind: null,
  entity_type: null,
  entity_id: null,
  status: 'sent',
  error: null,
  sent_at: '2026-06-14T12:00:00Z',
  message_id: null,
  body_size: 10,
}

function Sms({ rows, expandedId = null, onToggle = vi.fn() }: { rows: MessageLogRow[]; expandedId?: string | null; onToggle?: (id: string | null) => void }) {
  const details = useMessageDetails({ list: 'logs.sms', rows })
  return <MessageLogList rows={rows} details={details} expandedId={expandedId} onToggle={onToggle} />
}
function Mail() {
  const details = useMailDetails([mail])
  return <MailLogLines row={mail} details={details} />
}

const fetchMock = vi.fn()

describe('log cards', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ values: { m1: { provider: 'acme' } } }) }))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('shows a message card as before and opens it', () => {
    const onToggle = vi.fn()
    const { rerender } = render(<Sms rows={[sms()]} onToggle={onToggle} />)
    expect(screen.getByText('+910000000001')).toBeInTheDocument()
    expect(screen.getByText('Your order has shipped')).toBeInTheDocument()
    expect(screen.getByText('From: JEFFIS')).toBeInTheDocument()
    expect(screen.getByText(/Jun/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button'))
    expect(onToggle).toHaveBeenCalledWith('m1')
    rerender(<Sms rows={[sms()]} expandedId="m1" onToggle={onToggle} />)
    expect(screen.getByText('Number unreachable')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/list-columns/values'))).toHaveLength(0)
  })

  it("shows or hides a message card's details by the person's columns and lines up added ones", async () => {
    const meta = { 'logs.sms': [{ key: 'provider', label: 'provider', format: 'text' as const, sortable: true }] }
    render(
      <ListColumnsProvider initial={{ choices: { 'logs.sms': ['kind', '-body', 'sent', '-from', '+provider'] }, meta }}>
        <Sms rows={[sms()]} />
      </ListColumnsProvider>
    )
    expect(screen.getByText('+910000000001')).toBeInTheDocument()
    expect(screen.queryByText('Your order has shipped')).not.toBeInTheDocument()
    expect(screen.queryByText('From: JEFFIS')).not.toBeInTheDocument()
    expect(screen.getByText(/Jun/)).toBeInTheDocument()
    expect(screen.getByText('Provider')).toBeInTheDocument()
    await waitFor(() => expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/api/admin/list-columns/values'))).toHaveLength(1))
  })

  it("shows or hides a mail card's details by the person's columns", () => {
    const { unmount } = render(<Mail />)
    expect(screen.getByText('To: buyer@x.test')).toBeInTheDocument()
    expect(screen.getByText('order_confirmed')).toBeInTheDocument()
    unmount()
    render(
      <ListColumnsProvider initial={{ choices: { 'logs.email': ['kind', '-to', 'sent', 'record', '-template'] }, meta: {} }}>
        <Mail />
      </ListColumnsProvider>
    )
    expect(screen.getByText('Order confirmed')).toBeInTheDocument()
    expect(screen.queryByText('To: buyer@x.test')).not.toBeInTheDocument()
    expect(screen.queryByText('order_confirmed')).not.toBeInTheDocument()
    expect(screen.getByText(/Jun/)).toBeInTheDocument()
  })
})
