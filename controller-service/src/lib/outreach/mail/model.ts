import type { ShopWay } from '../shops/contact-rules'
import type { ShopRow } from '../shops/model'

// Mails to businesses that never asked (docs/SHOP_EMAILS.md). Client-safe: no DB, no env.

export const MAILS_API = '/api/admin/ecom/outreach/mails'
export const MAIL_SETTINGS_API = `${MAILS_API}/settings`
export const MAIL_WORKFLOWS_API = `${MAILS_API}/workflows`
export const MAILS_PAGE_SIZE = 25
/** Their kind in the log of all mails (email_logs). */
export const MAIL_LOG = 'outreach_mail'

/** draft: nothing goes out. test: only to the test addresses. live: to businesses, each released by a person first. */
export const MAIL_MODES = ['draft', 'test', 'live'] as const
export type MailMode = (typeof MAIL_MODES)[number]

/** draft: waits for a person. queued: goes out in its turn. sent: waits for an answer. The others are ends. */
export const MAIL_STATES = ['draft', 'queued', 'sent', 'replied', 'no_answer', 'stopped', 'failed'] as const
export type MailState = (typeof MAIL_STATES)[number]
export const OPEN_STATES: readonly MailState[] = ['draft', 'queued', 'sent']

/** Why one ended. The first five are a no: nothing reaches the business again, on any way. */
export const END_REASONS = ['said_no', 'link', 'preview', 'other_way', 'complaint', 'signed_up', 'bounced', 'staff', 'run_ended', 'not_released', 'not_sent'] as const
export type EndReason = (typeof END_REASONS)[number]
/** Ends that left without a mail sent and without a no: the business may be written to after all. */
export const UNSENT_ENDS: readonly EndReason[] = ['staff', 'run_ended', 'not_released', 'not_sent']

/** Follow-ups a business gets at most; docs/SHOP_CONTACT_RULES.md. */
export const FOLLOW_UPS_MAX = 2
export const DAILY_LIMIT_MAX = 100
export const GAP_MINUTES_MAX = 240
/** Shops one press of "Write emails" takes: a day of releasing them by hand. */
export const WRITE_MAX = 50
/** What a person writes about a shop's own page is at least this long. */
export const SEEN_MIN = 10
export const SUBJECT_MAX = 200
export const BODY_MAX = 5000
export const TEST_ADDRESSES_MAX = 10
/** A draft nobody released is given up after this long. */
export const DRAFT_DAYS = 30
/** The words of an ended one are deleted after this long; that and when we wrote stays, so that nobody gets a second first mail. */
export const TEXT_DAYS = 180
/** What the name servers said about a domain is asked again after this long. */
export const DOMAIN_CHECK_DAYS = 30

/** Why an address is not written to. */
export const ADDRESS_FAULTS = ['form', 'placeholder', 'desk', 'throwaway', 'typo', 'no_domain', 'no_mail_server', 'refuses_mail'] as const
export type AddressFault = (typeof ADDRESS_FAULTS)[number]

export interface AddressCheck {
  address: string
  fault: AddressFault | null
  /** For a typing mistake: the domain that was meant. */
  meant: string | null
  /** info@, sales@: the business's own shared address. */
  role: boolean
  /** gmail.com and the like. */
  free: boolean
  mailHost: string | null
  checkedAt: string
}

/** What live sending still needs. */
export const MAIL_NEEDS = ['mailbox', 'fromName', 'fromAddress', 'postalAddress'] as const
export type MailNeed = (typeof MAIL_NEEDS)[number]

/** Why sending stopped by itself; a person switches it on again. */
export const STOP_REASONS = ['bounces', 'complaints', 'mailbox'] as const
export type StopReason = (typeof STOP_REASONS)[number]

export interface MailSettings {
  mode: MailMode
  fromName: string
  fromAddress: string
  /** Who writes and where they are: name of the business and a valid postal address. The laws ask for it in every mail. */
  postalAddress: string
  testAddresses: string[]
  /** Most mails in any 24 hours. */
  dailyLimit: number
  /** Minutes between two mails. */
  gapMinutes: number
  stopped: { at: string; reason: StopReason } | null
}

export interface MailSettingsView extends MailSettings {
  needs: MailNeed[]
  /** Mails to businesses in the last 24 hours; test mails don't count. */
  sentToday: number
}

export interface MailText {
  step: number
  subject: string
  body: string
  /** Days after the mail before it. */
  afterDays: number
  dueAt: string | null
  sentAt: string | null
  error: string | null
}

export interface MailRow {
  id: string
  address: string
  name: string
  country: string
  state: MailState
  reason: EndReason | null
  test: boolean
  /** Mails sent, and all there are. */
  sent: number
  steps: number
  lastAt: string
  runId: string | null
  workflowId: string | null
}

export interface MailDetail extends MailRow {
  /** Where the address is public, as the mail says it. */
  foundOn: string | null
  /** What a person saw on the business's own page before we wrote. */
  seenOn: string | null
  previewUrl: string | null
  check: { role: boolean; free: boolean; mailHost: string | null; checkedAt: string } | null
  mails: MailText[]
  /** What stands under the words of every one; the link to stop them is left out. */
  foot: string
  answer: string | null
  repliedAt: string | null
  conversationId: string | null
  createdAt: string
}

export interface MailList {
  rows: MailRow[]
  total: number
  page: number
  pageSize: number
}

/** A published workflow that writes to businesses. */
export interface MailWorkflow {
  id: string
  name: string
}

/** The ways that are a mail; mail_check needs what a person saw. */
export const isMailWay = (way: ShopWay): boolean => way === 'mail' || way === 'mail_check'

type Listed = Pick<ShopRow, 'status' | 'way' | 'email' | 'mail' | 'seen'>
/** A listed shop that has got no mail from us yet and may get one, if somebody looks at its own page first where that is asked. */
export const unwritten = (s: Listed): boolean => s.status === 'found' && isMailWay(s.way) && !!s.email && !s.mail
export const mayWrite = (s: Listed): boolean => unwritten(s) && (s.way === 'mail' || !!s.seen)
