import { describe, it, expect, vi } from 'vitest'

const t = (key: string, values?: Record<string, unknown>) => `T(${key}${values ? ' ' + JSON.stringify(values) : ''})`
vi.mock('next-intl/server', () => ({ getTranslations: async () => t }))

import { apiMessage, translateApiError } from '@storefront/lib/api-messages'

describe('apiMessage', () => {
  it('maps known texts and patterns, passes others through', () => {
    expect(apiMessage('Storage quota exceeded', t)).toBe('T(common.apiErrors.drive.quota)')
    expect(apiMessage('Files can be up to 10 MB', t)).toBe('T(common.apiErrors.drive.tooBig {"mb":"10"})')
    expect(apiMessage('Files can be up to 25 MB', t)).toBe('T(ui.chat.errors.fileTooBig)')
    expect(apiMessage('Login successful', t)).toBe('T(common.apiMessages.loginSuccessful)')
    expect(apiMessage("This isn't a valid GSTIN. It has 15 characters, like 29ABCDE1234F1Z5.", t)).toBe('T(auth.errors.business.gstinInvalid)')
    expect(apiMessage('Something else', t)).toBe('Something else')
  })
})

describe('translateApiError', () => {
  it('translates error, message and field texts, keeping the rest', async () => {
    const res = Response.json(
      { error: 'Validation failed', message: 'OTP sent', fields: { pincode: 'Must be exactly 6 digits', other: 'raw' }, channel: 'sms' },
      { status: 400 }
    )
    const out = await translateApiError(res)
    expect(out.status).toBe(400)
    expect(await out.json()).toEqual({
      error: 'T(common.apiErrors.validationFailed)',
      message: 'T(common.apiMessages.otpSent)',
      fields: { pincode: 'T(common.apiErrors.fields.sixDigits)', other: 'raw' },
      channel: 'sms',
    })
  })

  it('returns the same response when nothing is known or the body is not JSON', async () => {
    const plain = new Response('Not found', { status: 404 })
    expect(await translateApiError(plain)).toBe(plain)
    const unknown = Response.json({ message: 'hello', items: [] })
    expect(await translateApiError(unknown)).toBe(unknown)
  })
})
