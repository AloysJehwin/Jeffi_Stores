import { getShowcaseById, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { outreachPool } from '../db'
import type { OutreachContact } from '../types'
import type { JobContext, ToolContext } from './types'

// Where a contact's Showcase site stands. A workflow's contact keeps the status it came with, so the site and the messages
// sent are asked, not the contact's status alone.

type For = Pick<ToolContext, 'contact' | 'job' | 'unlimited'>

export const isPublished = (c: Pick<OutreachContact, 'status'>) => c.status === 'published' || c.status === 'claimed'

export async function siteOf(contact: Pick<OutreachContact, 'showcase_site_id'>): Promise<ShowcaseSiteRow | null> {
  if (!contact.showcase_site_id) return null
  return getShowcaseById(contact.showcase_site_id).catch(() => null)
}

export const isUp = (contact: Pick<OutreachContact, 'status'>, site: Pick<ShowcaseSiteRow, 'status'> | null | undefined): boolean => isPublished(contact) || site?.status === 'live'

/** When a test number's run began: a link or a live site left by an earlier test does not count, so every test goes through it all. Null for anyone else. */
export function testSince({ job, unlimited }: Pick<ToolContext, 'job' | 'unlimited'>): string | null {
  const at = unlimited && job ? new Date((job.context as Partial<JobContext> | undefined)?.testSince ?? job.created_at).getTime() : NaN
  return Number.isNaN(at) ? null : new Date(at).toISOString()
}

/** Whether their site is live, as far as this run is concerned. For a test number only a publish of this run counts, by its event: a live site published again keeps its first date. */
export async function siteLive(ctx: For, site: Pick<ShowcaseSiteRow, 'status'> | null | undefined): Promise<boolean> {
  if (!isUp(ctx.contact, site)) return false
  const since = testSince(ctx)
  if (!since || ctx.contact.status === 'claimed') return true
  const r = await outreachPool().query(`SELECT 1 FROM outreach_events WHERE contact_id = $1 AND kind = 'published' AND created_at >= $2 LIMIT 1`, [ctx.contact.id, since])
  return (r?.rows?.length ?? 0) > 0
}

/** True when a preview_ready message to this contact went out (did not fail), since `since` when given, and none is owed: one asked for later that did not go (preview_pending, runtime.ts). */
export async function previewSent(contactId: string, since?: string): Promise<boolean> {
  const r = await outreachPool().query(
    `SELECT 1 FROM outreach_messages m
      WHERE contact_id = $1 AND direction = 'out' AND template_slug = 'outreach/preview_ready' AND COALESCE(status, '') <> 'failed'${since ? ' AND created_at >= $2' : ''}
        AND NOT EXISTS (SELECT 1 FROM outreach_events e WHERE e.contact_id = m.contact_id AND e.kind = 'preview_pending' AND e.created_at > m.created_at)
      LIMIT 1`,
    since ? [contactId, since] : [contactId]
  )
  return (r?.rows?.length ?? 0) > 0
}

/** Whether the live or claim link went out (did not fail) since the site last went live; for a test number, since its run began. */
export async function publishLinkSent(ctx: For, template: 'site_live' | 'claim'): Promise<boolean> {
  const since = testSince(ctx)
  const r = await outreachPool().query(
    `SELECT 1 FROM outreach_messages
      WHERE contact_id = $1 AND direction = 'out' AND template_slug = $2 AND COALESCE(status, '') <> 'failed'
        AND created_at >= COALESCE($3::timestamptz, (SELECT max(created_at) FROM outreach_events WHERE contact_id = $1 AND kind = 'published'), 'epoch'::timestamptz)
      LIMIT 1`,
    [ctx.contact.id, `outreach/${template}`, since]
  )
  return (r?.rows?.length ?? 0) > 0
}

// A person who got the link a little while ago remembers it, so a call talks from it even on a test run that sends it again.
export const RECENT_LINK_MS = 6 * 3600_000

/** When the preview link last went to this contact (and did not fail); null when it never did. */
export async function previewSentAt(contactId: string): Promise<Date | null> {
  const r = await outreachPool().query(
    `SELECT max(created_at) AS at FROM outreach_messages
      WHERE contact_id = $1 AND direction = 'out' AND template_slug = 'outreach/preview_ready' AND COALESCE(status, '') <> 'failed'`,
    [contactId]
  )
  const at = r?.rows?.[0]?.at
  return at ? new Date(at) : null
}

/** Whether the preview link of this site already went to this contact. */
export function siteLinkSent(ctx: For, site: Pick<ShowcaseSiteRow, 'createdAt'> | null | undefined): Promise<boolean> {
  const since = testSince(ctx)
  const made = site?.createdAt
  return previewSent(ctx.contact.id, since && (!made || Date.parse(since) > Date.parse(made)) ? since : made)
}
