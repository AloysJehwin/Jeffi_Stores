import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveDelhiveryToken: vi.fn() }))

import { documentsFilename } from '@/lib/documents/order-documents'

afterEach(() => {
  vi.useRealTimers()
})

describe('documentsFilename', () => {
  it('names a single order after its number', () => {
    expect(documentsFilename(['packing_slip'], ['ON-001'])).toBe('packing-slip-ON-001.pdf')
    expect(documentsFilename(['invoice', 'label'], ['ON-001'], 'Europe/Berlin')).toBe('documents-ON-001.pdf')
  })

  it("dates a set of orders on the store's calendar, India's when no zone is given", () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // Already 1 Jan in India, still 31 Dec in Berlin.
    vi.setSystemTime(new Date('2026-12-31T20:00:00Z'))
    expect(documentsFilename(['packing_slip'], ['ON-001', 'ON-002'])).toBe('order-packing-slip-2027-01-01.pdf')
    expect(documentsFilename(['packing_slip', 'label'], ['ON-001', 'ON-002'], 'Europe/Berlin')).toBe('order-documents-2026-12-31.pdf')
  })
})
