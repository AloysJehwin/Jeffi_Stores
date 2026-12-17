import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react'
import ReferClient from '@controller/app/(ecom)/ecom/dashboard/refer/ReferClient'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ReferClient', () => {
  it('shows the link under its label, copies it, and shares it on WhatsApp', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    render(<ReferClient link="https://ecom.jeffistores.in/?ref=racme234" waHref="https://wa.me/?text=hi" />)
    expect((screen.getByLabelText('Your referral link') as HTMLInputElement).value).toBe('https://ecom.jeffistores.in/?ref=racme234')
    expect(screen.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href')).toBe('https://wa.me/?text=hi')
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://ecom.jeffistores.in/?ref=racme234'))
    await waitFor(() => expect(screen.getByText('Link copied')).toBeTruthy())
  })
})
