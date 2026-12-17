// Merchant referral programme settings. The founder tunes the amounts with REFERRAL_REWARD_REFERRER_INR and
// REFERRAL_REWARD_REFEREE_INR; both default to ₹200. 0 turns that side off.

export const DEFAULT_REFERRAL_REWARD_INR = 200
/** Rewarded referrals one referrer can earn per calendar month (IST). */
export const MAX_REWARDED_PER_MONTH = 20

export interface ReferralRewards {
  referrerInr: number
  refereeInr: number
}

const amount = (v: string | undefined): number => {
  const n = v === undefined || v.trim() === '' ? NaN : Number(v)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : DEFAULT_REFERRAL_REWARD_INR
}

export function referralRewards(env: Record<string, string | undefined> = process.env): ReferralRewards {
  return { referrerInr: amount(env.REFERRAL_REWARD_REFERRER_INR), refereeInr: amount(env.REFERRAL_REWARD_REFEREE_INR) }
}
