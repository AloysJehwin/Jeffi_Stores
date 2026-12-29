import { describe, expect, it } from 'vitest'
import { adminZod } from '@/lib/i18n/api-text'

describe('adminZod', () => {
  it('words a code from the catalog', async () => {
    expect(await adminZod({ issues: [{ message: 'gstUsername' }] })).toBe('Enter the API username')
    expect(await adminZod({ issues: [{ message: 'amazonAdsBoth' }] })).toBe('Enter both the Client ID and the Client Secret of your Amazon Ads app.')
  })

  it('shows any other message as written', async () => {
    expect(await adminZod({ issues: [{ message: 'Too short' }] })).toBe('Too short')
  })

  it('says the request was invalid when there is no issue', async () => {
    expect(await adminZod({ issues: [] })).toBe('Invalid request')
  })
})
