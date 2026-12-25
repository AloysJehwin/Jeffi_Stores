import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, screen, within } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import TeamWaMessageRow from '@controller/components/controller/support/TeamWaMessageRow'
import { teamMsg } from './support-fixtures'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

afterEach(cleanup)

describe('TeamWaMessageRow', () => {
  it("names the teammate who sent a message and says when it couldn't go out", () => {
    const { rerender } = render(<TeamWaMessageRow m={teamMsg({ direction: 'out', sender: 'team', authorId: 'u1', authorName: 'Test Agent', body: 'Sending the link', status: 'sent' })} me="u1" />)
    expect(screen.getByText('You')).toBeTruthy()
    expect(screen.getByText('Sent')).toBeTruthy()
    rerender(<TeamWaMessageRow m={teamMsg({ direction: 'out', sender: 'team', authorId: 'u2', authorName: 'Other Agent', kind: 'template', body: 'Any news on your order?', status: 'failed', error: 'Outside the window' })} me="u1" />)
    expect(screen.getByText('Other Agent')).toBeTruthy()
    expect(screen.getByText('Template')).toBeTruthy()
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText("Couldn't send")).toBeTruthy()
    expect(within(alert).getByText('Outside the window')).toBeTruthy()
    expect(screen.queryByText('Failed')).toBeNull()
  })

  it("links a workflow's message to its run; the lead's own messages carry no sender", () => {
    const { rerender } = render(<TeamWaMessageRow m={teamMsg({ direction: 'out', sender: 'workflow', workflowName: 'Follow-up flow', runHref: '/workflows/runs/r1', body: 'Did you see the demo?', status: 'queued' })} me="u1" />)
    expect(screen.getByRole('link', { name: 'Workflow · Follow-up flow' }).getAttribute('href')).toBe('/workflows/runs/r1')
    expect(screen.getByText(/^Sending/)).toBeTruthy()
    rerender(<TeamWaMessageRow m={teamMsg({ body: 'Yes, call me', status: 'received' })} me="u1" />)
    expect(screen.getByText('Yes, call me')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByText('Received')).toBeNull()
  })

  it('shows an AI call with its flags and transcript link, and a system line', () => {
    const call = { id: 'call1', durationS: 95, outcome: 'interested', flags: { wants_demo: true, budget: 'small', callback: false }, href: '/outreach/calls/call1' }
    const { rerender } = render(<TeamWaMessageRow m={teamMsg({ kind: 'call', direction: 'out', sender: 'ai', body: 'Asked for a demo next week', call })} me="u1" />)
    expect(screen.getByText('AI call')).toBeTruthy()
    expect(screen.getByText('Asked for a demo next week')).toBeTruthy()
    expect(screen.getByText('Wants demo')).toBeTruthy()
    expect(screen.getByText('Budget: small')).toBeTruthy()
    expect(screen.queryByText(/Callback/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Transcript' }).getAttribute('href')).toBe('/outreach/calls/call1')
    rerender(<TeamWaMessageRow m={teamMsg({ kind: 'system', direction: 'out', sender: 'system', body: 'Handed off to Support' })} me="u1" />)
    expect(screen.getByText('Handed off to Support').tagName).toBe('P')
    expect(screen.queryByText('AI call')).toBeNull()
  })
})
