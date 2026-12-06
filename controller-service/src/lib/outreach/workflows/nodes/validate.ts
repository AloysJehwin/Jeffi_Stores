import { normalizePhone } from '../../phone'
import type { NodeExecutor } from './types'

const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/
const blank = (v: unknown) => v == null || (typeof v === 'string' ? v.trim() === '' : false)

/** What data.validate finds in the rendered config. Pure: the dry run and the tests share it. */
export function checkFields(config: Record<string, unknown>) {
  const errors: { field: string; error: string }[] = []
  let phone = ''
  let email = ''
  if (!blank(config.phone)) {
    const p = normalizePhone(config.phone)
    if (p) phone = p
    else errors.push({ field: 'phone', error: 'invalid_phone' })
  }
  if (!blank(config.email)) {
    const e = String(config.email).trim().toLowerCase()
    if (EMAIL.test(e)) email = e
    else errors.push({ field: 'email', error: 'invalid_email' })
  }
  const req = config.required && typeof config.required === 'object' && !Array.isArray(config.required) ? (config.required as Record<string, unknown>) : {}
  for (const [name, v] of Object.entries(req)) if (blank(v)) errors.push({ field: name, error: 'required' })
  return { valid: errors.length === 0, errors, phone, email }
}

export const dataValidate: NodeExecutor = {
  async execute(ctx) {
    const r = checkFields(ctx.config)
    return { kind: 'next', port: r.valid ? 'valid' : 'invalid', output: r }
  },
}
