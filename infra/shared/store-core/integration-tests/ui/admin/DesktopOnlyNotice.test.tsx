import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const back = vi.fn<(...a: any[]) => any>()
vi.mock('next/navigation', () => ({ useRouter: () => ({ back }) }))
const mobile = vi.hoisted(() => ({ value: false }))
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => mobile.value }))

import DesktopOnlyNotice from '@/components/admin/DesktopOnlyNotice'
import EmailBlockBuilder from '@/components/admin/email-composer/EmailBlockBuilder'

describe('DesktopOnlyNotice', () => {
  afterEach(() => {
    mobile.value = false
  })

  it('offers Go back only when it is the whole page, and keeps extra links', () => {
    const { rerender } = render(<DesktopOnlyNotice><a href="/x">View</a></DesktopOnlyNotice>)
    expect(screen.getByText('Open this on a computer')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Go back/ })).not.toBeInTheDocument()
    rerender(<DesktopOnlyNotice back />)
    fireEvent.click(screen.getByRole('button', { name: /Go back/ }))
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('shows phones a read-only email preview instead of the block builder', () => {
    mobile.value = true
    render(<EmailBlockBuilder blocks={[{ type: 'text', html: '<p>Hello</p>' }]} onChange={() => {}} />)
    expect(screen.getByText('Build this email on a computer')).toBeInTheDocument()
    expect(screen.getByTitle('Email preview')).toHaveAttribute('sandbox', '')
  })
})
