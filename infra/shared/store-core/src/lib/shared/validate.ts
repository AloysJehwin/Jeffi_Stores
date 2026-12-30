import { z } from 'zod'
import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { normalizeDob } from '@/lib/shared/format'
import { addressFormat, countryNameFor, postcodeMatches, regionOf, type AddressField, type AddressFormat } from '@/lib/shared/address-formats'
import { isIndiaStore } from '@/lib/region/country-policy'
import { storedPhone } from '@/lib/shared/phone'

const DEV_LOG_START = Date.now()
const DEV_LOG_WINDOW = 15 * 60 * 1000

export const zUuid = z.string().uuid()

export const zEmail = z
  .string()
  .email()
  .transform(v => v.toLowerCase())

export const zIndianPin = z.string().regex(/^\d{6}$/, 'Must be exactly 6 digits')

export const zPositiveInt = z.number().int().min(1)

export const zNonEmpty = z.string().trim().min(1, 'Must not be empty')

export const zCurrency = z.coerce.number().min(0)

export const zPhone = z.string().regex(/^[6-9]\d{9}$/, 'Must be a 10-digit Indian mobile number')

/** 'IN' returns zPhone itself. Elsewhere a string schema whose output is storedPhone()'s form, message 'invalidFormat'. */
export function zPhoneFor(country: string) {
  if (isIndiaStore({ country })) return zPhone
  return z
    .string()
    .trim()
    .refine(v => storedPhone(v, country) !== null, 'invalidFormat')
    .transform(v => storedPhone(v, country) as string)
}

export const zDob = z
  .string()
  .transform(v => normalizeDob(v))
  .refine((v): v is string => v !== null, { message: 'Enter a valid date of birth' })

/** A postcode for the country: India keeps zIndianPin; elsewhere the address-format pattern, upper-cased. */
export function zPostal(country: string): z.ZodString {
  const format = addressFormat(country)
  if (format.country === 'IN') return zIndianPin
  const text = z.string().trim().toUpperCase().max(20)
  return format.postcode ? text.refine(v => postcodeMatches(format, v), 'invalidFormat') : text
}

// Optional address fields come back '' rather than null: the columns are NOT NULL.
function zText(max: number, required: boolean): z.ZodType<string> {
  const text = z.string().trim().max(max)
  return required ? text.min(1, 'Must not be empty') : text.nullish().transform(v => v ?? '')
}

function zRegion(format: AddressFormat): z.ZodType<string> {
  const text = zText(100, format.required.includes('region'))
  if (!format.regions) return text
  return text.refine(v => v === '' || regionOf(format, v) !== null, 'invalidOption').transform(v => regionOf(format, v)?.name ?? v)
}

function zPostcode(format: AddressFormat): z.ZodType<string> {
  const text = z.string().trim().toUpperCase().max(20)
  const checked = format.postcode ? text.refine(v => v === '' || postcodeMatches(format, v), 'invalidFormat') : text
  return format.required.includes('postcode') ? checked.min(1, 'Must not be empty') : checked.nullish().transform(v => v ?? '')
}

/** Address fields by the country's rules; India keeps today's schemas. Elsewhere a field the country does not use
 *  comes back '' (a city-state's city as the country name) and a listed region comes back as its name. */
export function zAddress(country: string) {
  const format = addressFormat(country)
  if (format.country === 'IN') {
    return z.object({ address_line1: zNonEmpty, address_line2: z.string().nullish(), city: zNonEmpty, state: zNonEmpty, postal_code: zIndianPin })
  }
  const has = (field: AddressField) => format.fields.includes(field)
  // optional(): without it zod rejects an absent key ("expected nonoptional") instead of filling the value in.
  const unused = (value: string) => z.unknown().optional().transform(() => value)
  return z.object({
    address_line1: zText(255, true),
    address_line2: has('line2') ? z.string().trim().max(255).nullish() : unused(''),
    city: has('city') ? zText(100, format.required.includes('city')) : unused(countryNameFor(format.country)),
    state: has('region') ? zRegion(format) : unused(''),
    postal_code: has('postcode') ? zPostcode(format) : unused(''),
  })
}

// i18n-keys: common.validation.*
// i18n-keys: common.apiErrors.validationFailed
type Issue = { code: string; message: string; origin?: string; minimum?: number | bigint; maximum?: number | bigint; inclusive?: boolean; format?: string }
type Say = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean }

/** English messages the shared schemas above write; the catalog words them under `common.validation`. */
const KNOWN_MESSAGES: Record<string, string> = {
  'Must be exactly 6 digits': 'pin',
  'Must be a 10-digit Indian mobile number': 'phoneIndian',
  'Must not be empty': 'notEmpty',
  'Enter a valid date of birth': 'dob',
  'A note is required': 'noteRequired',
}

/** True when the message is zod's own wording (a schema's hand-written message shows as written). */
function isZodDefault(issue: Issue): boolean {
  if (issue.code === 'invalid_type') return issue.message.startsWith('Invalid input: expected ')
  try {
    const out = z.locales.en().localeError(issue as never)
    return (typeof out === 'string' ? out : out?.message) === issue.message
  } catch {
    return false
  }
}

/** One issue in the caller's language: a code a schema wrote or a message the helpers know, else zod's default by its code. */
function issueText(say: Say, issue: Issue): string {
  const known = KNOWN_MESSAGES[issue.message]
  if (known) return say(`validation.${known}`)
  if (!issue.message.includes('.') && say.has(`validation.${issue.message}`)) return say(`validation.${issue.message}`)
  if (!isZodDefault(issue)) return issue.message
  const sized = (origin: string | undefined) => (origin === 'string' ? 'string' : origin === 'array' || origin === 'set' ? 'items' : origin === 'number' || origin === 'int' || origin === 'bigint' ? 'number' : null)
  switch (issue.code) {
    case 'invalid_type':
      return say(/received undefined$/.test(issue.message) ? 'validation.required' : 'validation.invalidValue')
    case 'too_small': {
      const min = Number(issue.minimum)
      const kind = sized(issue.origin)
      if (kind === 'string') return say('validation.tooShort', { min })
      if (kind === 'items') return say('validation.tooFew', { min })
      if (kind === 'number') return say(issue.inclusive === false ? 'validation.tooSmallExclusive' : 'validation.tooSmall', { min })
      return issue.message
    }
    case 'too_big': {
      const max = Number(issue.maximum)
      const kind = sized(issue.origin)
      if (kind === 'string') return say('validation.tooLong', { max })
      if (kind === 'items') return say('validation.tooMany', { max })
      if (kind === 'number') return say(issue.inclusive === false ? 'validation.tooLargeExclusive' : 'validation.tooLarge', { max })
      return issue.message
    }
    case 'invalid_format':
      return say(issue.format === 'email' ? 'validation.email' : issue.format === 'uuid' || issue.format === 'guid' ? 'validation.invalidId' : issue.format === 'url' ? 'validation.invalidUrl' : 'validation.invalidFormat')
    case 'invalid_value':
      return say('validation.invalidOption')
    default:
      return issue.message
  }
}

type FailBody = { error: string; fields?: Record<string, string> }

function failBody(issues: readonly Issue[], text: (issue: Issue) => string, error: string): FailBody {
  const fields: Record<string, string> = {}
  for (const issue of issues as readonly (Issue & { path?: readonly PropertyKey[] })[]) {
    const key = (issue.path ?? []).join('.')
    if (key) fields[key] = text(issue)
  }
  return Object.keys(fields).length > 0 ? { error, fields } : { error }
}

/** The 400 response. Its body is written when it is read, so the texts come in the caller's language and
 *  every caller keeps using `parseBody` synchronously; where no catalog is loaded the English shows. */
function failure(issues: readonly Issue[]): NextResponse {
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let payload: FailBody
      try {
        const t = (await getTranslations('common')) as unknown as Say
        payload = t.has('apiErrors.validationFailed') ? failBody(issues, issue => issueText(t, issue), t('apiErrors.validationFailed')) : failBody(issues, issue => issue.message, 'Validation failed')
      } catch {
        payload = failBody(issues, issue => issue.message, 'Validation failed')
      }
      controller.enqueue(new TextEncoder().encode(JSON.stringify(payload)))
      controller.close()
    },
  })
  return new NextResponse(body, { status: 400, headers: { 'content-type': 'application/json' } })
}

type ParseOk<T> = { ok: true; data: T }
type ParseFail = { ok: false; response: NextResponse }
type ParseResult<T> = ParseOk<T> | ParseFail

export function parseBody<T>(schema: z.ZodType<T>, data: unknown, context?: string): ParseResult<T> {
  const result = schema.safeParse(data)

  if (result.success) {
    return { ok: true, data: result.data }
  }

  const fields: Record<string, string> = {}
  for (const issue of result.error.issues) {
    const key = issue.path.join('.')
    if (key) {
      fields[key] = issue.message
    }
  }

  if (process.env.NODE_ENV === 'development' && Date.now() - DEV_LOG_START <= DEV_LOG_WINDOW) {
    const label = context ? ` [${context}]` : ''
    process.stdout.write(
      `[VAL-FAIL]${label} body=${JSON.stringify(data)} errors=${JSON.stringify(fields || result.error.issues.map(i => i.message))}\n`
    )
  }

  return { ok: false, response: failure(result.error.issues as readonly Issue[]) }
}
