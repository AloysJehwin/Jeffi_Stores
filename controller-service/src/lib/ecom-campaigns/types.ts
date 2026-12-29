// Ecom's own campaigns (controller Marketing -> Campaigns). Client-safe: types and constants only.

export const CONTACT_FIELDS = ['name', 'email', 'phone', 'company', 'city', 'tags', 'consent'] as const
export type ContactField = (typeof CONTACT_FIELDS)[number]
export type Mapping = Partial<Record<ContactField, string>>

export const DATASET_SOURCES = ['upload', 'google_sheet', 'manual', 'platform'] as const
export type DatasetSource = (typeof DATASET_SOURCES)[number]

/** Platform data a dataset can pull: store owners and merchants, sign-up leads, support enquiries, an outreach list. */
export const PLATFORM_KINDS = ['owners', 'leads', 'enquiries', 'outreach'] as const
export type PlatformKind = (typeof PLATFORM_KINDS)[number]

export type Consent = 'opted_in' | 'unknown' | 'opted_out'

export interface Dataset {
  id: string
  name: string
  source: DatasetSource
  source_ref: { spreadsheetId?: string; sheetTitle?: string; kind?: PlatformKind; listId?: string; fileName?: string; scenario?: string; after?: number }
  mapping: Mapping
  columns: string[]
  default_consent: 'opted_in' | 'unknown'
  auto_sync: boolean
  row_count: number
  last_synced_at: string | null
  last_sync: SyncSummary | null
  created_at: string
  updated_at: string
}

export interface SyncSummary {
  total: number
  inserted: number
  updated: number
  removed: number
  invalid: number
  duplicates: number
  error?: string | null
  at: string
}

export interface Contact {
  id: string
  dataset_id: string
  name: string | null
  email: string | null
  phone: string | null
  company: string | null
  city: string | null
  tags: string[]
  fields: Record<string, string>
  email_valid: boolean
  phone_valid: boolean
  consent: Consent
  source_row: number | null
  manual: boolean
  updated_at: string
}

export const RULE_OPS = ['eq', 'neq', 'contains', 'not_contains', 'empty', 'not_empty', 'gt', 'lt', 'older_than_days', 'within_days', 'has_tag', 'not_tag'] as const
export type RuleOp = (typeof RULE_OPS)[number]
export interface Rule {
  /** A contact field, `dataset`, `email_valid`, `phone_valid`, `created_at`, or `fields.<key>` for a custom field. */
  field: string
  op: RuleOp
  value?: string
}
export interface Rules {
  match: 'all' | 'any'
  conditions: Rule[]
}

export interface Segment {
  id: string
  name: string
  description: string | null
  dataset_ids: string[]
  rules: Rules
  created_at: string
  updated_at: string
}

export const CAMPAIGN_KINDS = ['broadcast', 'drip', 'follow_up', 'reengagement'] as const
export type CampaignKind = (typeof CAMPAIGN_KINDS)[number]
export const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'running', 'paused', 'completed', 'cancelled'] as const
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]
export const CHANNELS = ['email', 'whatsapp', 'sms'] as const
export type Channel = (typeof CHANNELS)[number]
/** Who a later step goes to: everyone who got the step before, or only those who did not open or click it. */
export const STEP_CONDITIONS = ['all', 'not_opened', 'not_clicked'] as const
export type StepCondition = (typeof STEP_CONDITIONS)[number]

export interface EmailContent {
  subject: string
  preheader?: string
  body: string
  /** A button under the body; {ctaUrl} in the body is the same link. */
  ctaLabel?: string
  ctaUrl?: string
}
/** A library template (WhatsApp ones must be Meta-approved); vars fill {{1}}, {{2}}… from merge fields. */
export interface TemplateContent {
  slug: string
  vars: Record<string, string>
  buttonUrl?: string
}
export interface Step {
  id: string
  delayHours: number
  when: StepCondition
  email?: EmailContent
  whatsapp?: TemplateContent
  sms?: TemplateContent
  /** A coupon of the platform, by its id: {coupon} is its code, and links to our own site take it along. */
  coupon?: string
}

export interface Campaign {
  id: string
  name: string
  kind: CampaignKind
  status: CampaignStatus
  segment_id: string | null
  /** The automatic campaign it is (scenarios/catalog.ts): its people are found live, never picked. */
  scenario: string | null
  steps: Step[]
  start_at: string | null
  started_at: string | null
  completed_at: string | null
  quiet_start: number
  quiet_end: number
  rate_per_minute: number
  /** Messages per India day across all channels; null = no limit. */
  daily_limit: number | null
  require_consent: boolean
  last_run_at: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

export const RECIPIENT_STATUSES = ['sending', 'sent', 'failed', 'skipped', 'suppressed'] as const
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number]

export const stepChannels = (s: Step): Channel[] => CHANNELS.filter(c => !!s[c])

/** Days between two automatic messages to one person (pause.ts), and how long whoever wrote to us gets none. */
export const PAUSE = { default: 3, min: 1, max: 30 }
export const ANSWERED_DAYS = 7

/** How long after a message a sign-up, a payment or a visit still counts as brought by it. */
export const OUTCOME_DAYS = 14
