import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'

const intl = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next-intl', () => ({ useLocale: () => intl.locale, useTranslations: () => (key: string) => key }))

import TranslatableText from '@/components/shared/TranslatableText'

const ID = '11111111-2222-3333-4444-555555555555'
const props = { kind: 'rfq_message' as const, id: ID, endpoint: '/api/business/translate' }

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  intl.locale = 'en'
})

describe('TranslatableText', () => {
  it('shows text already in the viewer script with no toggle', () => {
    render(<TranslatableText text="Please send 20 boxes" {...props} />)
    expect(screen.getByText('Please send 20 boxes')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('translates on request, keeps it, and goes back to the original', async () => {
    intl.locale = 'hi'
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: '20 डिब्बे भेजें' })))
    vi.stubGlobal('fetch', fetchMock)
    render(<TranslatableText text="Please send 20 boxes" {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'translate' }))
    await waitFor(() => expect(screen.getByText('20 डिब्बे भेजें')).toBeTruthy())
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe(`/api/business/translate?kind=rfq_message&id=${ID}&locale=hi`)
    fireEvent.click(screen.getByRole('button', { name: 'showOriginal' }))
    expect(screen.getByText('Please send 20 boxes')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'translate' }))
    expect(screen.getByText('20 डिब्बे भेजें')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('says so when the translation fails', async () => {
    intl.locale = 'ta'
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 502 })))
    render(<TranslatableText text="Please send 20 boxes" {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'translate' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'failed' })).toBeTruthy())
    expect(screen.getByText('Please send 20 boxes')).toBeTruthy()
  })
})
