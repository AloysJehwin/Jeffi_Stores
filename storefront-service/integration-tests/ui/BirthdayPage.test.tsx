import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

// The birthday link's form and its loading picture show how a date is written in the reader's language.
const reader = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next-intl', async () => ({ ...(await import('../../../infra/shared/store-core/tests/helpers/next-intl')).client, useLocale: () => reader.locale }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('token=t1') }))
vi.mock('@/components/i18n/LocaleLink', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import BirthdayPage from '@storefront/app/(storefront)/birthday/page'

describe('birthday page', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ firstName: 'Asha' }) })))
  })

  it.each([
    ['en', 'dd/mm/yyyy'],
    ['de', 'TT.MM.JJJJ'],
  ])('hints at the date format in %s, while loading and in the field', async (locale, hint) => {
    reader.locale = locale
    render(<BirthdayPage />)
    expect(screen.getByRole('status')).toHaveTextContent(hint)
    const save = await screen.findByRole('button', { name: /save/i })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText(hint)).toBeInTheDocument()
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByText(hint))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
})
