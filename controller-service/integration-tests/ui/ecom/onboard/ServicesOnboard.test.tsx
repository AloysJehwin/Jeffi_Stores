import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

const visitor = vi.hoisted(() => ({ abroad: false }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@controller/app/(ecom)/ecom/_visitor/Visitor', async importOriginal => ({
  ...(await importOriginal<typeof import('@controller/app/(ecom)/ecom/_visitor/Visitor')>()),
  useVisitorAbroad: () => visitor.abroad,
}))

import ServicesOnboard from '@controller/app/(ecom)/ecom/onboard/ServicesOnboard'

afterEach(cleanup)

const NOTE = 'Outside India, Messaging and Documents aren’t offered on their own yet. You can open a store instead.'

describe('ServicesOnboard', () => {
  it('a visitor in Germany hears before the form that these come only with a store for now, and can open one', () => {
    visitor.abroad = true
    const onStore = vi.fn()
    render(<ServicesOnboard services={['messaging']} ownerName={null} onBack={() => {}} onStore={onStore} />)
    const note = screen.getByText(NOTE)
    expect(note.compareDocumentPosition(screen.getByText('Workspace name')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open a store' }))
    expect(onStore).toHaveBeenCalled()
  })

  it('a visitor in India gets the form as before, with no notice', () => {
    visitor.abroad = false
    render(<ServicesOnboard services={['documents']} ownerName={null} onBack={() => {}} onStore={() => {}} />)
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open a store' })).toBeNull()
    expect(screen.getByText('Workspace name')).toBeInTheDocument()
  })
})
