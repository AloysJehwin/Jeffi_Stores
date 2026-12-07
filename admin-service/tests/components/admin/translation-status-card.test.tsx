import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

const overview = vi.fn()
vi.mock('@/lib/i18n/content/settings', () => ({ translationOverview: () => overview() }))

import TranslationStatusCard from '@admin/app/(admin)/admin/settings/_components/TranslationStatusCard'

const summary = { pending: 4, failed: 3, ready: 13, monthInr: 12.5, paused: false, backfill: null }
const base = {
  source: 'en',
  summary,
  locales: [
    { locale: 'hi', ready: 13, pending: 4, failed: 3, stale: 1, human: 3 },
    { locale: 'ta', ready: 0, pending: 0, failed: 0, stale: 0, human: 0 },
  ],
  entities: [
    { entity: 'product', ready: 13, pending: 4, failed: 0 },
    { entity: 'category', ready: 0, pending: 0, failed: 3 },
  ],
}

describe('TranslationStatusCard', () => {
  afterEach(cleanup)

  it('shows the totals, a row per language and a line per kind of content', async () => {
    overview.mockResolvedValue(base)
    render(await TranslationStatusCard())
    expect(screen.getByText('Translation status')).toBeTruthy()
    expect(screen.getByText('Translated from English. Counts are one per field and language.')).toBeTruthy()
    expect(screen.getByText('Hindi')).toBeTruthy()
    expect(screen.getByText('Products')).toBeTruthy()
    expect(screen.getByText('13 translated · 4 in progress · 0 failed')).toBeTruthy()
    expect(screen.queryByText('Paused')).toBeNull()
  })

  it('flags a paused job', async () => {
    overview.mockResolvedValue({ ...base, summary: { ...summary, paused: true } })
    render(await TranslationStatusCard())
    expect(screen.getByText('Paused')).toBeTruthy()
  })

  it('asks for a second language when there is nothing to translate into', async () => {
    overview.mockResolvedValue({ ...base, locales: [] })
    render(await TranslationStatusCard())
    expect(screen.getByText('Offer a second language to see translation status.')).toBeTruthy()
  })

  it('says so when the status cannot be read', async () => {
    overview.mockRejectedValue(new Error('relation "content_translations" does not exist'))
    render(await TranslationStatusCard())
    expect(screen.getByText('The translation status is not available yet.')).toBeTruthy()
  })
})
