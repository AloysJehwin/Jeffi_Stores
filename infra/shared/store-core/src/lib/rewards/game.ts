import crypto from 'crypto'
import { TIME_ZONE, addZonedDays, isValidTimeZone, startOfZonedDay, zonedParts, zonedToday, type Locale } from '@jeffi/i18n'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { insertUserCoupon } from '@/lib/loyalty/coupons'
import { couponStatusSql, type CouponStatus } from './account-coupons'
import {
  isWithinWindow,
  rewardsGameConfig,
  rewardsGamePlayable,
  type HomepageSection,
  type RewardPlayLimit,
  type RewardPrize,
  type RewardsGameConfig,
} from '@/lib/catalog/homepage-sections'

// The homepage rewards game: one play per user per period, a weighted prize, a personal coupon.
// Plays are keyed by the section's gameKey, not its row id: publish recreates rows and a copy onto
// the other surface keeps the key, so limits hold across both.

export const REWARD_GAME_CAMPAIGN_PREFIX = 'reward_game:'

export interface GamePlay {
  prizeId: string
  prizeLabel: string
  playedAt: string
  coupon: {
    id: string
    code: string
    discountType: 'fixed' | 'percentage'
    value: number
    minPurchase: number
    maxDiscount: number | null
    validUntil: string | null
    status: CouponStatus
  } | null
}

export interface GameState {
  canPlay: boolean
  /** When the next play opens, for daily/weekly limits; null for once-only or when a play is available. */
  nextPlayAt: string | null
  lastPlay: GamePlay | null
}

/** The live, active, in-window rewards section carrying this key (either surface). */
export async function findLiveGame(gameKey: string): Promise<RewardsGameConfig | null> {
  const rows = await queryMany<Pick<HomepageSection, 'config' | 'starts_at' | 'ends_at'>>(
    `SELECT config, starts_at, ends_at FROM homepage_sections
     WHERE type = 'rewards_game' AND is_active = true AND config->>'gameKey' = $1
     ORDER BY updated_at DESC`,
    [gameKey]
  )
  for (const row of rows) {
    if (!isWithinWindow(row)) continue
    const game = rewardsGameConfig(row)
    if (rewardsGamePlayable(game)) return game
  }
  return null
}

/** A prize label the store translated: its source text and the shopper's. */
export type PrizeLabel = { source: string; text: string }

/**
 * The live game's prize labels in the shopper's language, by prize id: only those translated (the section rows'
 * `config.prizes.<n>.label`, homepage_section entity). Empty for the content language.
 */
export async function prizeTranslations(gameKey: string, locale: Locale | null): Promise<Map<string, PrizeLabel>> {
  const out = new Map<string, PrizeLabel>()
  if (!locale) return out
  const rows = await queryMany<Pick<HomepageSection, 'id' | 'type' | 'config'>>(
    `SELECT id::text AS id, type, config FROM homepage_sections
     WHERE type = 'rewards_game' AND is_active = true AND config->>'gameKey' = $1
     ORDER BY updated_at DESC`,
    [gameKey]
  )
  if (!rows.length) return out
  const { localizeSectionRows } = await import('@/lib/i18n/content/site-content')
  const shown = await localizeSectionRows(rows, locale)
  rows.forEach((row, i) => {
    const translated = new Map(rewardsGameConfig(shown[i]).prizes.map(p => [p.id, p.label]))
    for (const p of rewardsGameConfig(row).prizes) {
      const text = translated.get(p.id)
      if (text && text !== p.label && !out.has(p.id)) out.set(p.id, { source: p.label, text })
    }
  })
  return out
}

/** A play with its prize in the shopper's language; a prize renamed since the play keeps the label it was won with. */
export function translatePlay<P extends Pick<GamePlay, 'prizeId' | 'prizeLabel'>>(play: P, labels: ReadonlyMap<string, PrizeLabel>): P
export function translatePlay<P extends Pick<GamePlay, 'prizeId' | 'prizeLabel'>>(play: P | null, labels: ReadonlyMap<string, PrizeLabel>): P | null
export function translatePlay<P extends Pick<GamePlay, 'prizeId' | 'prizeLabel'>>(play: P | null, labels: ReadonlyMap<string, PrizeLabel>): P | null {
  const hit = play ? labels.get(play.prizeId) : undefined
  return play && hit && hit.source === play.prizeLabel ? { ...play, prizeLabel: hit.text } : play
}

/** The game's state and result in the shopper's language. */
export async function localizeGameState(state: GameState, gameKey: string, locale: Locale | null): Promise<GameState> {
  if (!state.lastPlay || !locale) return state
  return { ...state, lastPlay: translatePlay(state.lastPlay, await prizeTranslations(gameKey, locale)) }
}

export async function localizePlayResult(result: PlayResult, gameKey: string, locale: Locale | null): Promise<PlayResult> {
  if (!locale) return result
  return { ...result, play: translatePlay(result.play, await prizeTranslations(gameKey, locale)) }
}

type Translate = (key: string, values?: Record<string, string>) => string

/** A won coupon's description, built from the catalog key: `t` is storefront.home.rewards in some language. */
export function rewardCouponDescription(prizeLabel: string, t?: Translate | null): string {
  return t ? t('couponDescription', { prize: prizeLabel }) : `Rewards game: ${prizeLabel}`
}

/** storefront.home.rewards in `locale`, else the store's content language (the coupon row is the store's record). */
async function rewardsT(locale?: Locale | null): Promise<Translate | null> {
  try {
    const { getTranslations } = await import('next-intl/server')
    const lang = locale ?? (await (await import('@/lib/i18n/content/source')).getContentLocales()).source
    return (await getTranslations({ locale: lang, namespace: 'storefront.home.rewards' })) as unknown as Translate
  } catch {
    return null
  }
}

/** Prize labels of won coupons in the shopper's language, by coupon id; only coupons a game issued. */
export async function wonCouponLabels(couponIds: readonly string[], locale: Locale | null): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!locale || !couponIds.length) return out
  const plays = await queryMany<{ coupon_id: string; game_key: string; prize_id: string; prize_label: string }>(
    `SELECT coupon_id::text AS coupon_id, game_key::text AS game_key, prize_id, prize_label
     FROM reward_game_plays WHERE coupon_id = ANY($1::uuid[])`,
    [couponIds]
  )
  const keys = [...new Set(plays.map(p => p.game_key))]
  const byGame = new Map(await Promise.all(keys.map(async k => [k, await prizeTranslations(k, locale)] as const)))
  for (const p of plays) {
    const labels = byGame.get(p.game_key)
    out.set(p.coupon_id, labels ? translatePlay({ prizeId: p.prize_id, prizeLabel: p.prize_label }, labels).prizeLabel : p.prize_label)
  }
  return out
}

/** Won coupons' descriptions in the shopper's language, by coupon id: the catalog line around the translated prize. */
export async function wonCouponDescriptions(couponIds: readonly string[], locale: Locale | null): Promise<Map<string, string>> {
  const labels = await wonCouponLabels(couponIds, locale)
  if (!labels.size) return labels
  const t = await rewardsT(locale)
  return new Map([...labels].map(([id, label]) => [id, rewardCouponDescription(label, t)]))
}

/** SQL for the period a play counts against, evaluated in the store's timezone. */
const PERIOD_SQL = `CASE $1::text
  WHEN 'daily' THEN to_char(now() AT TIME ZONE public.store_tz(), 'YYYY-MM-DD')
  WHEN 'weekly' THEN to_char(now() AT TIME ZONE public.store_tz(), 'IYYY-"W"IW')
  ELSE 'once' END`

/** Picks by weight with crypto randomness; the prize list is never empty here. */
export function pickPrize(prizes: RewardPrize[], roll = crypto.randomInt(1_000_000) / 1_000_000): RewardPrize {
  const total = prizes.reduce((sum, p) => sum + p.weight, 0)
  let cursor = roll * total
  for (const prize of prizes) {
    cursor -= prize.weight
    if (cursor < 0) return prize
  }
  return prizes[prizes.length - 1]
}

/** Midnight (daily) or Monday midnight (weekly) in the store's zone after `now` (India's when none is given). The day
 *  is found on the zone's own calendar, so a clock change never moves it. */
export function nextPeriodStart(limit: RewardPlayLimit, now = new Date(), timeZone: string = TIME_ZONE): string | null {
  if (limit === 'once') return null
  const daysAhead = limit === 'daily' ? 1 : ((8 - zonedParts(timeZone, now).weekday) % 7) || 7
  return startOfZonedDay(timeZone, addZonedDays(timeZone, zonedToday(timeZone, now), daysAhead)).toISOString()
}

function toPlay(row: PlayRow): GamePlay {
  return {
    prizeId: row.prize_id,
    prizeLabel: row.prize_label,
    playedAt: new Date(row.played_at).toISOString(),
    coupon: row.code && row.coupon_id
      ? {
          id: row.coupon_id,
          code: row.code,
          discountType: row.discount_type === 'percentage' ? 'percentage' : 'fixed',
          value: Number(row.discount_value),
          minPurchase: Number(row.min_purchase_amount ?? 0),
          maxDiscount: row.max_discount_amount == null ? null : Number(row.max_discount_amount),
          validUntil: row.valid_until ? new Date(row.valid_until).toISOString() : null,
          status: row.coupon_status ?? 'usable',
        }
      : null,
  }
}

interface PlayRow {
  prize_id: string
  prize_label: string
  played_at: string
  coupon_id: string | null
  code: string | null
  discount_type: string | null
  discount_value: string | null
  min_purchase_amount: string | null
  max_discount_amount: string | null
  valid_until: string | null
  coupon_status: CouponStatus | null
  /** The zone the play periods run in (public.store_tz()). */
  store_tz?: string | null
}

const PLAY_SELECT = `SELECT p.prize_id, p.prize_label, p.played_at, c.id AS coupon_id, c.code, c.discount_type, c.discount_value,
    c.min_purchase_amount, c.max_discount_amount, c.valid_until, public.store_tz() AS store_tz,
    CASE WHEN c.id IS NULL THEN NULL ELSE ${couponStatusSql('p.user_id')} END AS coupon_status
  FROM reward_game_plays p LEFT JOIN coupons c ON c.id = p.coupon_id`

export async function getGameState(game: RewardsGameConfig, userId: string): Promise<GameState> {
  const current = await queryOne<PlayRow>(
    `${PLAY_SELECT} WHERE p.game_key = $2 AND p.user_id = $3 AND p.period_key = (${PERIOD_SQL})`,
    [game.playLimit, game.gameKey, userId]
  )
  const last =
    current ??
    (await queryOne<PlayRow>(`${PLAY_SELECT} WHERE p.game_key = $1 AND p.user_id = $2 ORDER BY p.played_at DESC LIMIT 1`, [
      game.gameKey,
      userId,
    ]))
  return {
    canPlay: !current,
    // Postgres vouched for the zone; one this runtime lacks reads as India's rather than failing the page.
    nextPlayAt: current ? nextPeriodStart(game.playLimit, new Date(), current.store_tz && isValidTimeZone(current.store_tz) ? current.store_tz : TIME_ZONE) : null,
    lastPlay: last ? toPlay(last) : null,
  }
}

export type PlayResult = { ok: true; play: GamePlay; repeated: boolean }

/**
 * One transaction: claim the period with ON CONFLICT DO NOTHING (the unique index is the limit), then
 * issue the coupon for the prize. A repeat in the same period returns the existing play unchanged, so
 * a double tap or a retry can never issue a second coupon.
 */
export async function playGame(game: RewardsGameConfig, userId: string): Promise<PlayResult> {
  const prize = pickPrize(game.prizes)
  const t = prize.kind === 'none' ? null : await rewardsT()
  return withTransaction<PlayResult>(async client => {
    const claimed = await client.query<{ id: string }>(
      `INSERT INTO reward_game_plays (game_key, user_id, period_key, prize_id, prize_label)
       VALUES ($2, $3, (${PERIOD_SQL}), $4, $5)
       ON CONFLICT (game_key, user_id, period_key) DO NOTHING
       RETURNING id`,
      [game.playLimit, game.gameKey, userId, prize.id, prize.label]
    )
    const playId = claimed.rows[0]?.id
    if (!playId) {
      const existing = await client.query<PlayRow>(
        `${PLAY_SELECT} WHERE p.game_key = $2 AND p.user_id = $3 AND p.period_key = (${PERIOD_SQL})`,
        [game.playLimit, game.gameKey, userId]
      )
      if (!existing.rows[0]) throw new Error('Reward play vanished')
      return { ok: true, play: toPlay(existing.rows[0]), repeated: true }
    }
    if (prize.kind !== 'none') {
      const validUntil = new Date(Date.now() + prize.validDays * 86_400_000)
      const coupon = await insertUserCoupon(client, {
        prefix: 'WIN',
        description: rewardCouponDescription(prize.label, t),
        discountType: prize.kind === 'percent' ? 'percentage' : 'fixed',
        value: prize.value,
        minPurchase: prize.minPurchase,
        maxDiscount: prize.maxDiscount,
        validUntil,
        campaign: `${REWARD_GAME_CAMPAIGN_PREFIX}${game.gameKey}`,
        userId,
      })
      await client.query(`UPDATE reward_game_plays SET coupon_id = $1 WHERE id = $2`, [coupon.id, playId])
    }
    const fresh = await client.query<PlayRow>(`${PLAY_SELECT} WHERE p.id = $1`, [playId])
    return { ok: true, play: toPlay(fresh.rows[0]), repeated: false }
  })
}
