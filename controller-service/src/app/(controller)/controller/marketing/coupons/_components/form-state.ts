import { asInput, type BenefitInput } from '@controller/lib/platform-coupons/schema'
import { COUPON_ADDONS, type CouponAddon, type CouponBenefitKind, type PlatformCoupon } from '@controller/lib/platform-coupons/types'
import type { z } from 'zod'

// The coupon form's fields as typed. Numbers stay text until the schema checks them, so a slip ('5-0') is a problem to
// put right and not an empty field, which would mean "no limit".

export interface BenefitForm {
  key: number
  kind: CouponBenefitKind
  design: 'ai' | 'theme' | 'any'
  /** How the plan gets cheaper. */
  by: 'percent' | 'rupees'
  percent: string
  /** Off a month of the plan, or into the wallet. */
  rupees: string
  months: string
  /** null = any plan. */
  plans: string[] | null
  addon: CouponAddon
}

export interface CouponForm {
  code: string
  name: string
  note: string
  benefits: BenefitForm[]
  startsOn: string
  endsOn: string
  maxClaims: string
  useWithinDays: string
  audience: PlatformCoupon['audience']
  region: PlatformCoupon['region']
  emails: string
  offered: boolean
}

const BLANK: Omit<BenefitForm, 'key' | 'kind'> = { design: 'ai', by: 'percent', percent: '', rupees: '', months: '3', plans: null, addon: COUPON_ADDONS[0] }
const text = (n: number | null) => (n == null ? '' : String(n))

export function formOf(c: PlatformCoupon | null): CouponForm {
  const i = c && asInput(c)
  return {
    code: i?.code ?? '',
    name: i?.name ?? '',
    note: i?.note ?? '',
    benefits: (i?.benefits ?? []).map((b, key) => {
      const base = { ...BLANK, key, kind: b.kind }
      if (b.kind === 'design') return { ...base, design: b.design, percent: text(b.percentOff) }
      if (b.kind === 'plan') return { ...base, by: b.percentOff == null ? 'rupees' : 'percent', percent: text(b.percentOff), rupees: text(b.amountOffInr), months: text(b.months), plans: b.plans }
      return b.kind === 'addon' ? { ...base, addon: b.addon, months: text(b.months) } : { ...base, rupees: text(b.amountInr) }
    }),
    startsOn: i?.startsOn ?? '',
    endsOn: i?.endsOn ?? '',
    maxClaims: text(i?.maxClaims ?? null),
    useWithinDays: text(i?.useWithinDays ?? null),
    audience: i?.audience ?? 'everyone',
    region: i?.region ?? 'any',
    emails: i?.emails?.join('\n') ?? '',
    offered: i?.offered ?? false,
  }
}

/** null when empty, NaN when it is no number. */
export const num = (typed: string) => (typed.trim() ? Number(typed.replace(/[\s,]/g, '')) : null)
const must = (typed: string) => num(typed) ?? NaN

export function benefitOf(b: BenefitForm): z.input<typeof BenefitInput> {
  switch (b.kind) {
    case 'design':
      return { kind: 'design', design: b.design, percentOff: must(b.percent) }
    case 'plan':
      return { kind: 'plan', percentOff: b.by === 'percent' ? must(b.percent) : null, amountOffInr: b.by === 'rupees' ? must(b.rupees) : null, months: must(b.months), plans: b.plans }
    case 'addon':
      return { kind: 'addon', addon: b.addon, months: must(b.months) }
    case 'wallet_credit':
      return { kind: 'wallet_credit', amountInr: must(b.rupees) }
  }
}

export const addressesOf = (typed: string) => typed.split(/[\s,;]+/).filter(Boolean)

/** The form as the schema reads it. */
export const inputOf = (f: CouponForm) => ({
  ...f,
  benefits: f.benefits.map(benefitOf),
  startsOn: f.startsOn || null,
  endsOn: f.endsOn || null,
  maxClaims: num(f.maxClaims),
  useWithinDays: num(f.useWithinDays),
  emails: addressesOf(f.emails),
})

export const COUPON_PICKS = ['aiDesign', 'theme', 'half', 'third', 'addon', 'wallet'] as const
export type CouponPick = (typeof COUPON_PICKS)[number]

type Fill = Partial<BenefitForm> & { kind: CouponBenefitKind }
const FILL: Record<CouponPick, (list: BenefitForm[]) => Fill> = {
  aiDesign: () => ({ kind: 'design', design: 'ai', percent: '100' }),
  theme: () => ({ kind: 'design', design: 'theme', percent: '100' }),
  half: () => ({ kind: 'plan', by: 'percent', percent: '50' }),
  third: () => ({ kind: 'plan', by: 'percent', percent: '30' }),
  // The next one the coupon doesn't give yet.
  addon: list => ({ kind: 'addon', addon: COUPON_ADDONS.find(a => !list.some(b => b.kind === 'addon' && b.addon === a)) ?? COUPON_ADDONS[0] }),
  wallet: list => ({ kind: 'wallet_credit', rupees: list.find(b => b.kind === 'wallet_credit')?.rupees || '500' }),
}

/** The benefits after a quick pick: it fills the fields of what the coupon gives already, else adds it. */
export function withPick(list: BenefitForm[], pick: CouponPick): BenefitForm[] {
  const fill = FILL[pick](list)
  const at = list.findIndex(b => b.kind === fill.kind && (b.kind !== 'design' || b.design === fill.design) && (b.kind !== 'addon' || b.addon === fill.addon))
  if (at >= 0) return list.map((b, i) => (i === at ? { ...b, ...fill } : b))
  return [...list, { ...BLANK, ...fill, key: Math.max(-1, ...list.map(b => b.key)) + 1 }]
}
