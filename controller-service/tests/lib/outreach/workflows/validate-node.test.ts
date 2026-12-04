import { describe, it, expect } from 'vitest'

import { checkFields, dataValidate } from '@controller/lib/outreach/workflows/nodes/validate'

const run = (config: Record<string, unknown>) => dataValidate.execute({ config } as any) as Promise<any>

describe('data.validate', () => {
  it('normalises the phone to +91 and lower-cases the email', async () => {
    const r = await run({ phone: '98765 43210', email: ' Owner@Example.COM ' })
    expect(r).toEqual({ kind: 'next', port: 'valid', output: { valid: true, errors: [], phone: '+919876543210', email: 'owner@example.com' } })
    expect((await run({ phone: '+91 98765-43210' })).output.phone).toBe('+919876543210')
  })

  it('takes the invalid exit for a junk phone or email, naming each field', async () => {
    const r = await run({ phone: '12345', email: 'nope' })
    expect(r.port).toBe('invalid')
    expect(r.output).toMatchObject({ valid: false, phone: '', email: '', errors: [{ field: 'phone', error: 'invalid_phone' }, { field: 'email', error: 'invalid_email' }] })
  })

  it('checks only what is set', () => {
    expect(checkFields({ phone: '', email: '  ' })).toEqual({ valid: true, errors: [], phone: '', email: '' })
    expect(checkFields({})).toMatchObject({ valid: true })
  })

  it('each required value must render non-empty', async () => {
    const r = await run({ required: { name: 'Asha', city: '  ', note: '', age: 0 } })
    expect(r.port).toBe('invalid')
    expect(r.output.errors).toEqual([{ field: 'city', error: 'required' }, { field: 'note', error: 'required' }])
  })
})
