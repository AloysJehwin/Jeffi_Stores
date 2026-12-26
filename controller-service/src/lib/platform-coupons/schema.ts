import { z } from 'zod'
import { TIME_ZONE, addZonedDays, startOfZonedDay, zonedToday } from '@jeffi/i18n'
import { COUPON_ADDONS, COUPON_CODE, COUPON_LIMITS, cleanCouponCode, type CouponBenefit, type PlatformCoupon } from './types'

// A coupon as staff type it, checked by the console's form and by its routes alike. Days are typed in Indian time. A
// problem's message is its key under `coupons.problems` (controller.console). Client-safe.

/** What the numbers without a place in COUPON_LIMITS may be. */
export const COUPON_FORM_LIMITS = { offInr: 100_000, owners: 1_000_000, useDays: 1000 } as const

export const COUPON_PROBLEMS = [
  'code', 'name', 'note', 'noBenefit', 'tooManyBenefits', 'sameBenefit', 'percent', 'rupees', 'percentOrRupees', 'planMonths', 'addonMonths', 'plans', 'wallet',
  'day', 'dayOrder', 'maxClaims', 'useWithinDays', 'email', 'tooManyEmails', 'invalid',
  // Only the server knows these.
  'codeTaken', 'planUnknown', 'locked', 'fewerThanTaken', 'ended', 'taken', 'gone',
] as const
export type CouponProblem = (typeof COUPON_PROBLEMS)[number]

const p = (problem: CouponProblem) => problem
const whole = (min: number, max: number, problem: CouponProblem) => z.number(problem).int(problem).min(min, problem).max(max, problem)

const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)
const day = z.string().refine(isDay, p('day')).nullable().default(null)

export const BenefitInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('design'), design: z.enum(['ai', 'theme', 'any']), percentOff: whole(1, 100, 'percent') }),
  z
    .object({
      kind: z.literal('plan'),
      percentOff: whole(1, 100, 'percent').nullable().default(null),
      amountOffInr: whole(1, COUPON_FORM_LIMITS.offInr, 'rupees').nullable().default(null),
      months: whole(1, COUPON_LIMITS.planMonths, 'planMonths'),
      plans: z.array(z.string().min(1).max(60)).min(1, p('plans')).transform(v => [...new Set(v)].sort()).nullable().default(null),
    })
    .refine(b => (b.percentOff == null) !== (b.amountOffInr == null), { message: p('percentOrRupees'), path: ['percentOff'] }),
  z.object({ kind: z.literal('addon'), addon: z.enum(COUPON_ADDONS), months: whole(1, COUPON_LIMITS.addonMonths, 'addonMonths') }),
  z.object({ kind: z.literal('wallet_credit'), amountInr: whole(1, COUPON_LIMITS.walletInr, 'wallet') }),
])

/** What a benefit is for: two of a coupon for the same thing would leave the owner with one of them unused. */
const target = (b: CouponBenefit) =>
  b.kind === 'design' ? `design ${b.design}` : b.kind === 'plan' ? `plan ${b.plans?.join(' ') ?? ''}` : b.kind === 'addon' ? `addon ${b.addon}` : b.kind

export const CouponInput = z
  .object({
    code: z.string().max(200, p('code')).transform(cleanCouponCode).refine(v => COUPON_CODE.test(v), p('code')),
    name: z.string().trim().min(1, p('name')).max(COUPON_LIMITS.nameMax, p('name')),
    note: z.string().trim().max(COUPON_LIMITS.noteMax, p('note')).transform(v => v || null).nullable().default(null),
    benefits: z
      .array(BenefitInput)
      .min(1, p('noBenefit'))
      .max(COUPON_LIMITS.benefits, p('tooManyBenefits'))
      .superRefine((list, ctx) => {
        list.forEach((b, i) => {
          if (list.slice(0, i).some(x => target(x) === target(b))) ctx.addIssue({ code: 'custom', message: p('sameBenefit'), path: [i] })
        })
      }),
    startsOn: day,
    endsOn: day,
    maxClaims: whole(1, COUPON_FORM_LIMITS.owners, 'maxClaims').nullable().default(null),
    useWithinDays: whole(1, COUPON_FORM_LIMITS.useDays, 'useWithinDays').nullable().default(null),
    audience: z.enum(['everyone', 'new']).default('everyone'),
    region: z.enum(['any', 'india', 'abroad']).default('any'),
    emails: z
      .array(z.string().trim().toLowerCase().pipe(z.email(p('email')).max(254, p('email'))))
      .max(COUPON_LIMITS.emails, p('tooManyEmails'))
      .transform(v => (v.length ? [...new Set(v)] : null))
      .nullable()
      .default(null),
    offered: z.boolean().default(false),
  })
  .refine(c => !c.startsOn || !c.endsOn || c.startsOn <= c.endsOn, { message: p('dayOrder'), path: ['endsOn'] })
export type CouponInput = z.output<typeof CouponInput>

export const isCouponId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)

/** Its problems by field ('benefits.0.percentOff'), the first of each. */
export function couponProblems(error: z.ZodError): Record<string, CouponProblem> {
  const out: Record<string, CouponProblem> = {}
  for (const i of error.issues) out[i.path.join('.')] ??= (COUPON_PROBLEMS as readonly string[]).includes(i.message) ? (i.message as CouponProblem) : 'invalid'
  return out
}

/** The instant a day begins. */
export const dayStart = (ymd: string) => startOfZonedDay(TIME_ZONE, ymd).toISOString()
/** The last instant of a day: a coupon can be taken until its last day is over. */
export const dayEnd = (ymd: string) => new Date(startOfZonedDay(TIME_ZONE, addZonedDays(TIME_ZONE, ymd, 1)).getTime() - 1).toISOString()
export const dayOf = (iso: string | null) => (iso ? zonedToday(TIME_ZONE, new Date(iso)) : null)

/** A coupon as the form holds it. */
export const asInput = (c: PlatformCoupon): CouponInput => ({
  code: c.code,
  name: c.name,
  note: c.note,
  benefits: c.benefits,
  startsOn: dayOf(c.startsAt),
  endsOn: dayOf(c.endsAt),
  maxClaims: c.maxClaims,
  useWithinDays: c.useWithinDays,
  audience: c.audience,
  region: c.region,
  emails: c.emails,
  offered: c.offered,
})

/** The same benefits in the same order (jsonb gives an object's keys back in another order). */
export const sameBenefits = (a: CouponBenefit[], b: CouponBenefit[]) => {
  const plain = (list: CouponBenefit[]) => JSON.stringify(list.map(x => Object.entries(x).sort(([k], [l]) => (k < l ? -1 : 1))))
  return plain(a) === plain(b)
}

export const COUPON_STATES = ['active', 'notStarted', 'paused', 'allTaken', 'runOut', 'ended'] as const
export type CouponState = (typeof COUPON_STATES)[number]

/** Whether owners can take it now, and if not, why (`taken`: owners who did). As claims.ts whyNot decides it. */
export function couponState(c: Pick<PlatformCoupon, 'status' | 'startsAt' | 'endsAt' | 'maxClaims'>, taken: number, now = Date.now()): CouponState {
  if (c.status !== 'active') return c.status
  if (c.endsAt && Date.parse(c.endsAt) <= now) return 'runOut'
  if (c.startsAt && Date.parse(c.startsAt) > now) return 'notStarted'
  return c.maxClaims != null && taken >= c.maxClaims ? 'allTaken' : 'active'
}

// No 0, O, 1 or I: a code is read out and typed by hand.
const READABLE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** A code nobody guesses, as 'K7MQ-3XRT'. */
export function makeCode(): string {
  const c = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => READABLE[b & 31]).join('')
  return `${c.slice(0, 4)}-${c.slice(4)}`
}
