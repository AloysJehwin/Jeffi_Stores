import { describe, it, expect } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import GithubNotice from '@controller/components/controller/GithubNotice'

describe('GithubNotice', () => {
  it('shows nothing without a to-do', () => {
    const { container } = render(<GithubNotice notice={null} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('asks for the username and links to Settings', () => {
    render(<GithubNotice notice={{ kind: 'no_login' }} />)
    expect(screen.getByRole('link', { name: 'Add it in Settings' })).toHaveAttribute('href', '/settings')
  })

  it('links the invitations to accept', () => {
    render(<GithubNotice notice={{ kind: 'invited', links: [{ label: 'acme/shop', href: 'https://github.com/acme/shop/invitations' }] }} />)
    expect(screen.getByRole('link', { name: 'acme/shop' })).toHaveAttribute('href', 'https://github.com/acme/shop/invitations')
  })

  it('stays closed once closed, and a new invitation shows again', () => {
    const invited = (label: string) => ({ kind: 'invited' as const, links: [{ label, href: `https://github.com/${label}/invitations` }] })
    const { container, rerender } = render(<GithubNotice notice={invited('acme/one')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close note' }))
    expect(container).toBeEmptyDOMElement()
    rerender(<GithubNotice notice={invited('acme/two')} />)
    expect(screen.getByRole('link', { name: 'acme/two' })).toBeInTheDocument()
  })
})
