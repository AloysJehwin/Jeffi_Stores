import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'

vi.mock('@/components/admin/support/AssignMenu', () => ({ default: ({ inMenu }: any) => <button type="button">{inMenu ? 'assign-row' : 'assign-button'}</button> }))
vi.mock('@/components/chat/PresenceBadge', () => ({ default: () => <i>presence</i> }))

import ChatTop, { ENDS_SOON_MS } from '@/components/admin/support/ChatTop'

// The phone is the width matchMedia reports: useIsMobile and the "…" fold both ask it.
let phone = true
const realMatchMedia = window.matchMedia
beforeEach(() => {
  phone = true
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width') ? phone : !phone, media: q, addEventListener() {}, removeEventListener() {} })) as any
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{ width: 1, height: 1 }] as unknown as DOMRectList)
})
afterEach(() => {
  cleanup()
  window.matchMedia = realMatchMedia
  vi.restoreAllMocks()
})

const base: any = {
  id: 's1', channel: 'web', status: 'open', handler: 'human', assignedAdminId: null, adminName: null,
  customer: { id: 'c1', name: 'Asha Test', phone: '+10000000000' }, ticket: 'T-100', customerLang: 'en',
}
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()

function top(session: any, more: Record<string, unknown> = {}) {
  const props = { me: 'me1', lang: 'en', onLanguage: vi.fn(), canWrite: true, busy: false, onAct: vi.fn(), onAssigned: vi.fn(), onBack: vi.fn(), onToggleInfo: vi.fn(), ...more }
  return { ...render(<ChatTop session={session} {...props} />), props }
}
const status = () => document.querySelector('[data-chat-status]')?.textContent

describe('ChatTop on a phone', () => {
  it('is back, picture, name and one status line, then Join chat and "…"; the name opens the details', () => {
    const { props } = top(base)
    fireEvent.click(screen.getByRole('button', { name: /Asha Test/ }))
    expect(props.onToggleInfo).toHaveBeenCalled()
    expect(status()).toBe('Waiting for an agent')
    const corner = document.querySelector('.action-corner')!
    expect(corner.getAttribute('data-fold')).toBe('menu')
    expect(within(corner.querySelector('[data-fold-primary]') as HTMLElement).getByRole('button', { name: /Join chat/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    // The number, the ticket, the link and the language button stay out of the top.
    expect(screen.queryByText('T-100')).toBeNull()
    expect(screen.queryByText('+10000000000')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Your chat language' }).closest('[data-fold-always]')).toBeTruthy()
    expect(screen.getByText('assign-row')).toBeTruthy()
  })

  it('says what matters now: closed, the reply window gone or ending soon, else who has the chat', () => {
    const { rerender, props } = top({ ...base, status: 'closed' })
    expect(status()).toBe('Closed')
    expect(screen.queryByRole('button', { name: /Join chat/ })).toBeNull()
    const again = (s: any) => rerender(<ChatTop session={s} {...(props as any)} />)
    again({ ...base, handler: 'ai' })
    expect(status()).toBe('Assistant is handling')
    again({ ...base, channel: 'whatsapp', handler: 'ai', waWindowExpiresAt: inHours(10) })
    expect(status()).toBe('Assistant is handling')
    again({ ...base, channel: 'whatsapp', handler: 'ai', waWindowExpiresAt: inHours(ENDS_SOON_MS / 3_600_000 - 1) })
    expect(status()).toMatch(/^Reply until /)
    again({ ...base, channel: 'whatsapp', handler: 'ai', waWindowExpiresAt: inHours(-1) })
    expect(status()).toBe('Template only')
    again({ ...base, assignedAdminId: 'me1', adminName: 'Me' })
    expect(status()).toBe('You are handling')
    expect(screen.queryByRole('button', { name: /Join chat|Take over/ })).toBeNull()
    again({ ...base, assignedAdminId: 'other', adminName: 'Ravi' })
    expect(status()).toBe('Ravi is handling')
    expect(screen.getByRole('button', { name: /Take over/ })).toBeTruthy()
  })

  it('folds the rest behind "…": a chosen row closes the menu and does its work', () => {
    const { props } = top({ ...base, assignedAdminId: 'other', adminName: 'Ravi' })
    const corner = document.querySelector('.action-corner')!
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(corner.hasAttribute('data-open')).toBe(true)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Close chat' }))
    expect(props.onAct).toHaveBeenCalledWith('close')
    expect(corner.hasAttribute('data-open')).toBe(false)
    expect(screen.getByRole('menuitem', { name: 'Hand back to the assistant' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Show customer panel' })).toBeTruthy()
  })

  it('without a details pane (the customer page) the name is plain text with the status under it', () => {
    top(base, { onToggleInfo: undefined, onBack: undefined, inCustomerPage: true })
    expect(screen.queryByRole('button', { name: /Asha Test/ })).toBeNull()
    expect(screen.getByText('Asha Test')).toBeTruthy()
    expect(status()).toBe('Waiting for an agent')
  })
})

describe('ChatTop from md up', () => {
  it('keeps the facts line and the actions in a row', () => {
    phone = false
    top({ ...base, channel: 'whatsapp', waProvider: 'meta', customerLang: 'hi', waWindowExpiresAt: inHours(5) })
    expect(screen.getByRole('link', { name: 'Asha Test' }).getAttribute('href')).toContain('/admin/customers/c1/view')
    expect(screen.getByText('T-100')).toBeTruthy()
    expect(screen.getByText('+10000000000')).toBeTruthy()
    expect(screen.getByText('Your number')).toBeTruthy()
    expect(screen.getByText('Customer writes in Hindi')).toBeTruthy()
    expect(document.querySelector('[data-chat-status]')).toBeNull()
    expect(document.querySelector('.action-corner')!.getAttribute('data-fold')).toBe('inline')
    expect(document.querySelector('[data-fold-always]')).toBeNull()
    expect(screen.getByText('assign-button')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Join chat/ })).toBeTruthy()
  })
})
