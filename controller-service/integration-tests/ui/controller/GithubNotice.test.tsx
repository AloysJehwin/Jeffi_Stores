import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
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
})
