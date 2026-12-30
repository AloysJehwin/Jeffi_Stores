import { describe, it, expect, vi } from 'vitest'
import { useEffect } from 'react'
import { render } from '@testing-library/react'

// The real next-intl: the setup's stand-in has no provider whose messages could change.
vi.unmock('next-intl')

import { useTranslations } from 'next-intl'
import StableIntlClientProvider from '@/components/i18n/StableIntlClientProvider'

function Probe({ seen }: { seen: unknown[] }) {
  const t = useTranslations('page')
  useEffect(() => {
    seen.push(t)
  }, [t])
  return <p>{t('title')}</p>
}

describe('StableIntlClientProvider', () => {
  it('keeps t() the same when a refresh sends equal messages, and changes it when the text changes', () => {
    const seen: unknown[] = []
    // A live refresh hands the provider a new messages object each time.
    const tree = (title: string) => (
      <StableIntlClientProvider locale="en" timeZone="Asia/Kolkata" messages={{ page: { title } }}>
        <Probe seen={seen} />
      </StableIntlClientProvider>
    )
    const { rerender, getByText } = render(tree('Orders'))
    rerender(tree('Orders'))
    rerender(tree('Orders'))
    expect(seen).toHaveLength(1)
    rerender(tree('Pending orders'))
    expect(getByText('Pending orders')).toBeTruthy()
    expect(seen).toHaveLength(2)
  })
})
