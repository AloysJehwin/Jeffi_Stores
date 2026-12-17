// Partner programme terms. PARTNER_COMMISSION_PCT (default 10) and PARTNER_COMMISSION_MONTHS (default 12) are business
// decisions; they are copied onto each partners row when an application is approved, so changing them later
// leaves existing partners on the terms they were given. The public page shows these values.

export const DEFAULT_COMMISSION_PCT = 10
export const DEFAULT_COMMISSION_MONTHS = 12

export interface PartnerTerms {
  pct: number
  months: number
}

export function partnerTerms(env: Record<string, string | undefined> = process.env): PartnerTerms {
  const pct = env.PARTNER_COMMISSION_PCT?.trim() ? Number(env.PARTNER_COMMISSION_PCT) : NaN
  const months = env.PARTNER_COMMISSION_MONTHS?.trim() ? Number(env.PARTNER_COMMISSION_MONTHS) : NaN
  return {
    pct: Number.isFinite(pct) && pct > 0 && pct <= 100 ? Math.round(pct * 100) / 100 : DEFAULT_COMMISSION_PCT,
    months: Number.isInteger(months) && months >= 1 && months <= 120 ? months : DEFAULT_COMMISSION_MONTHS,
  }
}
