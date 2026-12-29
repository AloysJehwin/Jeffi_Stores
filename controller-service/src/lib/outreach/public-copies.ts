import type { Queryable } from './db'
import { recordEvent } from './events'

// A picture they sent gets a public copy when it goes on their site (site-picture.ts). The site names only the one it
// shows now, so each copy is remembered on the contact: erasing them (erase.ts) removes the replaced ones too.

const KIND = 'picture_copied'
const UPLOAD_KEY = /showcase\/[0-9a-f-]{36}\/(?:logo|service|work|avatar)-[0-9a-f-]{36}\.webp/g

/** The uploaded pictures (showcase-builder/uploads.ts keys) named in these. */
export function uploadKeys(...parts: unknown[]): string[] {
  const text = parts.map(p => (p == null ? '' : typeof p === 'string' ? p : JSON.stringify(p))).join('\n')
  return [...new Set(text.match(UPLOAD_KEY) ?? [])]
}

/** Remembers a public copy of a picture they sent, so erasing them finds it when the site no longer shows it. */
export async function rememberPublicCopy(contactId: string, url: string, siteId: string): Promise<void> {
  const [key] = uploadKeys(url)
  if (key) await recordEvent(contactId, KIND, { actor: 'system', data: { key, site_id: siteId } })
}

/** The keys of every public copy made for the contact. */
export async function publicCopies(contactId: string, db: Queryable): Promise<string[]> {
  const r = await db.query(`SELECT data->>'key' AS key FROM outreach_events WHERE contact_id = $1 AND kind = $2`, [contactId, KIND])
  return uploadKeys(...r.rows.map(x => x.key))
}

/** Deletes a public copy that was not used after all. Never throws. */
export async function dropPublicCopy(url: string): Promise<void> {
  const [key] = uploadKeys(url)
  if (!key) return
  try {
    await (await import('@/lib/shared/s3')).deleteObjectKey(key)
  } catch (e) {
    console.warn(`[outreach] ${key} was not removed:`, (e as Error)?.message)
  }
}
