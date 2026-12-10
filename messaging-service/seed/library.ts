// The WhatsApp template library (seed/library/README.md): English entries and their translations as TemplateSeeds, in
// the catalog's own shapes. Kept out of CATALOG so nothing submits or installs them until someone picks them.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { TemplateSeed } from './catalog.js'

export const LIBRARY_LOCALES = ['hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'ur'] as const
export const LIBRARY_AUDIENCES = ['customer', 'owner', 'team', 'lead'] as const

export type LibraryButtons = { type: 'url'; label: string } | { type: 'quick_reply'; labels: string[] }
export interface LibraryEntry {
  slug: string; name: string; use_case: string; audience: (typeof LIBRARY_AUDIENCES)[number]
  meta_category: 'UTILITY' | 'MARKETING'; body: string; samples: Record<string, string>; buttons?: LibraryButtons; tags?: string[]
}
export type LibraryWords = Record<string, { body: string; buttons?: string[] }>

const ROOT = fileURLToPath(new URL('./library/', import.meta.url))
const LINK_HOST = 'https://img.jeffistores.in'

const parse = (file: string) => {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch (e: any) { throw new Error(`${file}: ${e.message}`) }
}

const readDir = (locale: string): Record<string, unknown> => {
  const dir = `${ROOT}${locale}/`
  if (!existsSync(dir)) return {}
  return Object.fromEntries(readdirSync(dir).filter(f => f.endsWith('.json')).sort()
    .map(f => [f.replace(/\.json$/, ''), parse(dir + f)]))
}

/** English entries by domain (file name). */
export const libraryEnglish = (): Record<string, LibraryEntry[]> => readDir('en') as Record<string, LibraryEntry[]>
/** Translated words by locale, then domain. */
export const libraryWords = (): Record<string, Record<string, LibraryWords>> =>
  Object.fromEntries(LIBRARY_LOCALES.map(l => [l, readDir(l) as Record<string, LibraryWords>]))

const varCount = (body: string) => new Set(body.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size

/** One entry as a seed, in English or with a translation's words. URL buttons follow the catalog's waLink layout. */
export function librarySeed(e: LibraryEntry, locale = 'en', words?: { body: string; buttons?: string[] }): TemplateSeed {
  const body = words?.body ?? e.body
  const variables: Record<string, string> = { ...e.samples }
  let buttons: { type: 'url' | 'quick_reply'; label: string; value?: string }[] | undefined
  if (e.buttons?.type === 'url') {
    const k = varCount(e.body)
    variables[String(k + 1)] = 'Jeffi Stores'
    variables[String(k + 2)] = 'demo'
    buttons = [{ type: 'url', label: words?.buttons?.[0] ?? e.buttons.label, value: `${LINK_HOST}/{{${k + 2}}}` }]
  } else if (e.buttons?.type === 'quick_reply') {
    buttons = e.buttons.labels.map((l, i) => ({ type: 'quick_reply', label: words?.buttons?.[i] ?? l }))
  }
  return {
    slug: e.slug, channel: 'whatsapp', name: e.name, category: e.meta_category === 'MARKETING' ? 'marketing' : 'transactional',
    locale, body, meta_category: e.meta_category, blocks_format: 'wa-content',
    blocks: { types: { 'twilio/text': { body } }, ...(buttons ? { buttons } : {}), variables },
    tags: ['library', e.audience, ...(e.tags ?? [])],
  }
}

/** Every library template in every language that has words for it. */
export function librarySeeds(): TemplateSeed[] {
  const en = libraryEnglish()
  const words = libraryWords()
  return Object.entries(en).flatMap(([domain, entries]) => entries.flatMap(e => [
    librarySeed(e),
    ...LIBRARY_LOCALES.flatMap(l => (words[l]?.[domain]?.[e.slug] ? [librarySeed(e, l, words[l][domain][e.slug])] : [])),
  ]))
}
