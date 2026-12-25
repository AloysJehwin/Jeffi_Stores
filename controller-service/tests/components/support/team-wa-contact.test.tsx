import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, screen, fireEvent } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import TeamWaContact from '@controller/components/controller/support/TeamWaContact'
import { contactPane, teamConv } from './support-fixtures'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

afterEach(cleanup)

describe('TeamWaContact', () => {
  it('shows the outreach contact, their consent, the last call and its links', () => {
    render(<TeamWaContact conv={teamConv()} contact={contactPane()} onClose={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Contact' })).toBeTruthy()
    expect(screen.getByText('+15555550142')).toBeTruthy()
    expect(screen.getByText('Lead Shop')).toBeTruthy()
    expect(screen.getByText('Hardware')).toBeTruthy()
    expect(screen.getByText(/^Agreed on /)).toBeTruthy()
    expect(screen.getByText('Yes')).toBeTruthy()
    expect(screen.getByText('Asked for a callback')).toBeTruthy()
    expect(screen.getByText('Transcript (2 turns)')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open contact' }).getAttribute('href')).toBe('/outreach/contacts/k1')
    expect(screen.getByRole('link', { name: /Showcase site/ }).getAttribute('href')).toBe('https://lead-shop.example.test')
  })

  it('says when they opted out or no contact is linked, and closes', () => {
    const onClose = vi.fn()
    const { rerender } = render(<TeamWaContact conv={teamConv()} contact={contactPane({ optedOutAt: '2026-12-22T10:00:00Z', flags: {}, lastCall: null, showcase: null })} onClose={onClose} />)
    expect(screen.getByText(/^Opted out on /)).toBeTruthy()
    expect(screen.queryByText(/^Agreed on /)).toBeNull()
    expect(screen.queryByText('Call flags')).toBeNull()
    expect(screen.getByText('No calls yet.')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Showcase site/ })).toBeNull()
    rerender(<TeamWaContact conv={teamConv()} contact={null} onClose={onClose} />)
    expect(screen.getByText('No outreach contact is linked to this chat.')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
    rerender(<TeamWaContact conv={teamConv()} contact={undefined} onClose={onClose} />)
    expect(screen.getByText('Loading...')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close store info' }))
    expect(onClose).toHaveBeenCalled()
  })
})
