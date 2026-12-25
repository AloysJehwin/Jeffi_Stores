import { describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
}))

import { recordId } from '@/lib/admin/record-id'

const ID = '05b9b708-1c2d-4e5f-8a9b-0c1d2e3f4a5b'

describe('recordId', () => {
  it('passes a record id through, in either case', () => {
    expect(recordId(ID)).toBe(ID)
    expect(recordId(ID.toUpperCase())).toBe(ID.toUpperCase())
  })

  it('answers not found for a word, a cut id or anything around one', () => {
    for (const id of ['new', 'create', '', '05b9b708', `${ID}x`, ` ${ID}`, `${ID}/view`]) {
      expect(() => recordId(id)).toThrow('NOT_FOUND')
    }
  })
})
