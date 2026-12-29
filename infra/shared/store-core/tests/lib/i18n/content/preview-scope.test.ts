import { describe, it, expect, vi } from 'vitest'

// React's per-request cache stands in as one request here.
vi.mock('react', async () => {
  const actual = await vi.importActual<any>('react')
  return {
    ...actual,
    cache: (fn: () => unknown) => {
      let value: unknown
      let done = false
      return () => (done ? value : ((done = true), (value = fn())))
    },
  }
})

import { isPreviewRequest, markPreviewRequest } from '@/lib/i18n/content/preview-scope'

describe('preview scope', () => {
  it('marks the request once a preview token is verified', () => {
    expect(isPreviewRequest()).toBe(false)
    markPreviewRequest()
    expect(isPreviewRequest()).toBe(true)
  })
})
