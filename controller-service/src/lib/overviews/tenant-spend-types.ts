import type { Basis } from './profitability'

// The Spend loader's shapes and categories, apart from the loader so client components can import them.

export type SpendCategory = 'ai' | 'cloud' | 'sms' | 'whatsapp' | 'email' | 'push' | 'apis' | 'delivery' | 'other'
export const SPEND_CATEGORIES: SpendCategory[] = ['ai', 'cloud', 'sms', 'whatsapp', 'email', 'push', 'apis', 'delivery', 'other']

/** Categories that have no per-store record, or only part of one (the page names what is missing). */
export const SPEND_GAP_CATEGORIES: SpendCategory[] = ['cloud', 'push', 'apis', 'delivery']

export const AI_CAPABILITIES = ['text', 'vision', 'image', 'video', 'audio', 'embed'] as const

/** How a line's amount was reached (the page words it). */
export type SpendHint = 'servers' | 'courier' | 'messages' | 'sends' | 'billShared' | 'domainsShared' | 'calls' | 'fees'

export interface SpendItem {
  key: string
  /** null: no store is named (shared). */
  tenant_id: string | null
  category: SpendCategory
  /** Who is paid: a provider, biller or courier key (anthropic, aws, twilio, courier, ...). */
  service: string
  label: string
  /** AI capability, message channel, billed service. */
  detail: string | null
  basis: Basis
  /** Calls, sends, shipments or debits this period. */
  units: number
  cur: number
  prev: number
  delta: number | null
  /** This period's amount per bucket. */
  buckets: Record<string, number>
  hint?: SpendHint
  /** A bill naming the store covers this period: the estimate gave way to it. */
  replaced?: boolean
}

export interface TenantSpendRow {
  id: string
  name: string
  slug: string
  status: string
  flagship: boolean
  total: { cur: number; prev: number; delta: number | null }
  /** This period's spend per category. */
  by: Record<SpendCategory, number>
}

export interface AiFeatureRow {
  tenant_id: string
  feature: string
  label: string
  calls: number
  cost: number
  providers: string[]
}

export interface SelfHostedRow {
  tenant_id: string
  provider: string
  label: string
  calls: number
  cost: number
}
