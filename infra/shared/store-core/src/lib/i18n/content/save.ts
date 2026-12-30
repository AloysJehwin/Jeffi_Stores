// Ask on save: a save marks what it changed as out of date and tells the browser, which offers to translate it.
// Nothing is translated here.
import { cookies } from 'next/headers'
import type { Locale } from '@jeffi/i18n'
import { queryMany } from '@/lib/shared/db'
import { childEntities, relatedRecords } from './children'
import { PROMPT_COOKIE, PROMPT_SECONDS, decodePrompt, encodePrompt, mergePrompt, type PromptItem } from './prompt'
import { markChanged } from './queue'
import { fieldOf, type ContentEntityName } from './registry'
import { entityTargets, getContentLocales, loadSources, type SourceRow } from './source'

export type SavedIds = readonly string[] | (() => Promise<readonly string[]>)

type Group = { entity: ContentEntityName; sources: SourceRow[] }

const resolve = async (ids: SavedIds) => [...(typeof ids === 'function' ? await ids() : ids)]

async function snapshot(entity: ContentEntityName, ids: string[]): Promise<Group[]> {
  const groups: Group[] = [{ entity, sources: await loadSources(entity, ids, { liveOnly: false }) }]
  if (!childEntities(entity).length) return groups
  const related = (await Promise.all(ids.map(id => relatedRecords(entity, id)))).flat()
  for (const child of childEntities(entity)) {
    const list = related.filter(r => r.entity === child).map(r => r.id)
    if (list.length) groups.push({ entity: child, sources: await loadSources(child, list, { liveOnly: false }) })
  }
  return groups
}

const textKey = (entity: string, field: string, text: string) => `${entity}\u0000${field}\u0000${text}`

// Text that was not there before. Compared by words, not ids: a re-created FAQ with the same words did not change.
function newText(before: Group[], after: Group): PromptItem[] {
  const had = new Set(before.flatMap(g => g.sources.flatMap(s => Object.entries(s.values).map(([f, v]) => textKey(g.entity, f, v)))))
  return after.sources
    .map(s => ({
      entity: after.entity,
      id: s.id,
      fields: Object.entries(s.values)
        .filter(([f, v]) => v && (fieldOf(after.entity, f)?.policy ?? 'keep') !== 'keep' && !had.has(textKey(after.entity, f, v)))
        .map(([f]) => f),
    }))
    .filter(item => item.fields.length)
}

// Of those, the fields still lacking a translation: memory may already have filled them.
async function untranslated(items: PromptItem[], entity: ContentEntityName, targets: Locale[]): Promise<PromptItem[]> {
  if (!items.length) return []
  const done = await queryMany<{ entity_id: string; field: string; n: number }>(
    `SELECT entity_id, field, count(*)::int AS n FROM content_translations
      WHERE entity = $1 AND entity_id = ANY($2::text[]) AND status = 'ready' AND locale = ANY($3::text[])
      GROUP BY entity_id, field`,
    [entity, items.map(i => i.id), targets]
  )
  const full = new Set(done.filter(r => r.n >= targets.length).map(r => `${r.entity_id}\u0000${r.field}`))
  return items.map(i => ({ ...i, fields: i.fields.filter(f => !full.has(`${i.id}\u0000${f}`)) })).filter(i => i.fields.length)
}

async function tellBrowser(items: PromptItem[]): Promise<void> {
  if (!items.length) return
  const jar = await cookies()
  const merged = mergePrompt(decodePrompt(jar.get(PROMPT_COOKIE)?.value), items)
  jar.set(PROMPT_COOKIE, encodePrompt(merged), { path: '/', maxAge: PROMPT_SECONDS, sameSite: 'lax' })
}

const warn = (err: unknown) => console.warn('[content-translation] looking at a save failed:', (err as Error).message)

/**
 * Call before a save writes, and the returned function after: `const saved = await trackTranslations('coupon', [id])`,
 * write, `await saved()`. A new record passes its id to `saved`. Never throws into the save.
 */
export async function trackTranslations(entity: ContentEntityName, ids: SavedIds): Promise<(savedIds?: SavedIds) => Promise<void>> {
  let targets: Locale[] = []
  let before: Group[] = []
  try {
    targets = entityTargets(entity, await getContentLocales())
    if (targets.length) before = await snapshot(entity, await resolve(ids))
  } catch (err) {
    warn(err)
    targets = []
  }
  return async savedIds => {
    if (!targets.length) return
    try {
      const after = await snapshot(entity, await resolve(savedIds ?? ids))
      const items: PromptItem[] = []
      for (const group of after) {
        await markChanged(group.entity, group.sources.map(s => s.id))
        items.push(...(await untranslated(newText(before, group), group.entity, targets)))
      }
      await tellBrowser(items)
    } catch (err) {
      warn(err)
    }
  }
}
