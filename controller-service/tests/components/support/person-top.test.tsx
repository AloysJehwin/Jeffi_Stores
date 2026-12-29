import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent } from '@testing-library/react'
import PersonTop from '@controller/components/controller/support/PersonTop'
import PersonAssign from '@controller/components/controller/support/PersonAssign'
import Translated from '@controller/components/controller/support/Translated'
import { channelState, leadPerson, ownerConv, personDetail, teamConv } from './support-fixtures'

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const patch = vi.fn()
let mm: typeof window.matchMedia

const phone = () => {
  window.matchMedia = ((q: string) => ({ matches: /max-width/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia
}

beforeEach(() => {
  mm = window.matchMedia
  patch.mockReset()
  vi.stubGlobal('fetch', vi.fn(async () => json({ members: [{ id: 'u1', name: 'Test Agent', role: 'support' }, { id: 'u2', name: 'Other Agent', role: 'support' }] })))
})
afterEach(() => {
  cleanup()
  window.matchMedia = mm
  vi.unstubAllGlobals()
})

const top = (person = personDetail()) =>
  render(<PersonTop person={person} me="u1" view="all" onView={() => {}} channels={['chat']} lang="en" onLanguage={() => {}} patch={patch} onClose={() => {}} infoOpen={false} metaError={null} />)
const line = () => document.querySelector('[data-chat-status]')?.textContent

describe('PersonTop on a phone', () => {
  it('a lead the workflow runs: Automated, and Take over as the main action', () => {
    phone()
    top(leadPerson())
    expect(line()).toBe('Automated')
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }))
    expect(patch).toHaveBeenCalledWith({ takeover: true })
  })

  it('a resolved chat says so and has no main action', () => {
    phone()
    top(personDetail({ status: 'resolved', assigneeId: 'u2', assigneeName: 'Other Agent' }))
    expect(line()).toBe('Resolved')
    expect(screen.queryByRole('button', { name: 'Assign to me' })).toBeNull()
  })

  it('a taken-over lead names who has it, and "…" hands it back', () => {
    phone()
    top(leadPerson({ assigneeId: 'u2', assigneeName: 'Other Agent', team: teamConv({ takenOverAt: '2026-12-29T10:00:00Z', takenOverBy: 'u2', takenOverByName: 'Other Agent' }) }))
    expect(line()).toBe('Other Agent')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hand back to workflow' }))
    expect(patch).toHaveBeenCalledWith({ takeover: false })
  })

  it('a WhatsApp reply: the window gone or about to go beats who has it', () => {
    phone()
    const at = (h: number) => new Date(Date.now() + h * 60 * 60_000).toISOString()
    const wa = (o: Parameters<typeof channelState>[1]) => personDetail({ assigneeId: 'u1', assigneeName: 'Test Agent', replyChannel: 'whatsapp', channels: [channelState('whatsapp', o)] })
    top(wa({ windowOpen: true, windowExpiresAt: at(20) }))
    expect(line()).toBe('You')
    cleanup()
    top(wa({ windowOpen: true, windowExpiresAt: at(1) }))
    expect(line()).toMatch(/^Reply until \S/)
    cleanup()
    top(wa({ windowOpen: false, windowExpiresAt: null }))
    expect(line()).toBe('Template only')
  })

  it('an owner with no store: the store search opens from "…" and closes with ×', () => {
    phone()
    top(personDetail({ owner: ownerConv({ tenantId: null }) }))
    expect(screen.queryByPlaceholderText('Link to a store')).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Link to a store' }))
    expect(screen.getByPlaceholderText('Link to a store')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByPlaceholderText('Link to a store')).toBeNull()
  })
})

describe('PersonAssign', () => {
  it('loads the members on first open and hands the pick on', async () => {
    const onAssign = vi.fn()
    render(<PersonAssign person={personDetail()} me="u1" assignee="Unassigned" onAssign={onAssign} />)
    fireEvent.click(screen.getByRole('button', { name: /^Assignee/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Other Agent' }))
    expect(onAssign).toHaveBeenCalledWith({ assigneeId: 'u2' })
    expect(screen.queryByRole('menuitem', { name: 'Other Agent' })).toBeNull()
  })
})

describe('Translated', () => {
  it('shows the text as it is without a translation, else the translation with the original one tap away', () => {
    const text = 'मेरा स्टोर बहुत धीमा है'
    const { rerender } = render(<Translated text={text} className="" />)
    expect(screen.getByText(text)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<Translated text={text} translation="My store is very slow" className="" />)
    expect(screen.getByText('My store is very slow')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Translated from Hindi · Show original' }))
    expect(screen.getByText(text)).toBeTruthy()
  })
})
