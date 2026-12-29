import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))

import DndCheck, { dndEvidence } from '@controller/app/(controller)/controller/workflows/DndCheck'

const calls: { url: string; init?: RequestInit }[] = []
let answer: unknown = {}
beforeEach(() => {
  calls.length = 0
  vi.clearAllMocks()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return { ok: !(answer && typeof answer === 'object' && 'error' in answer), json: async () => answer } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const contact = (o: object = {}) => ({ id: 'c1', phone: '+919876543210', dnd_status: 'unknown', ...o }) as any
const checked = { id: 9, contact_id: 'c1', call_id: null, kind: 'dnd_checked', data: { evidence: 'checked', by: 'Priya Raman', byId: 'a1' }, actor: 'admin:a1', created_at: '2026-12-29T06:00:00Z' }

describe('DndCheck', () => {
  it('an unchecked number offers the two answers; the one picked is asked first, then sent as the evidence', async () => {
    answer = { contact: contact({ dnd_status: 'clear' }), events: [checked] }
    const onDone = vi.fn()
    render(<DndCheck contact={contact()} events={[]} canWrite onDone={onDone} />)
    const mark = screen.getByTestId('dnd-mark')
    expect(within(mark).getByText('Not checked against the do-not-disturb list yet')).toBeTruthy()
    fireEvent.click(within(mark).getByRole('button', { name: 'The shop agreed to a call' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Clear ••••3210 for advertising calls?')).toBeTruthy()
    expect(within(dialog).getByText(/“The shop agreed to a call”/)).toBeTruthy()
    expect(calls).toHaveLength(0)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear for calls' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(answer))
    expect(calls[0].url).toBe('/api/admin/ecom/outreach/contacts/c1')
    expect(JSON.parse(String(calls[0].init!.body))).toEqual({ action: 'dnd_checked', evidence: 'consent' })
    expect(toast.success).toHaveBeenCalledWith('Cleared for advertising calls')
  })

  it('a refusal shows the server its reason and changes nothing', async () => {
    answer = { error: 'This number is on the do-not-disturb list, so it is not called' }
    const onDone = vi.fn()
    render(<DndCheck contact={contact()} events={[]} canWrite onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: 'I checked this number' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear for calls' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This number is on the do-not-disturb list, so it is not called'))
    expect(onDone).not.toHaveBeenCalled()
  })

  it('a cleared number says who cleared it, when and how; a listed number and a reader get no buttons', () => {
    const { rerender } = render(<DndCheck contact={contact({ dnd_status: 'clear' })} events={[checked]} canWrite onDone={vi.fn()} />)
    const said = screen.getByTestId('dnd-evidence').textContent ?? ''
    expect(said).toMatch(/^Cleared by Priya Raman on .+: the number was checked against the list$/)
    expect(screen.queryByTestId('dnd-mark')).toBeNull()
    rerender(<DndCheck contact={contact({ dnd_status: 'dnd' })} events={[]} canWrite onDone={vi.fn()} />)
    expect(screen.queryByTestId('dnd-mark')).toBeNull()
    rerender(<DndCheck contact={contact()} events={[]} canWrite={false} onDone={vi.fn()} />)
    expect(screen.queryByTestId('dnd-mark')).toBeNull()
    expect(dndEvidence([{ ...checked, data: { evidence: 'guess' } }] as any)).toBeNull()
    expect(dndEvidence([{ ...checked, data: { evidence: 'consent' } }] as any)).toEqual({ evidence: 'consent', by: 'admin:a1', at: '2026-12-29T06:00:00Z' })
  })
})
