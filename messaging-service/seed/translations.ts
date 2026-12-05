// The catalog's WhatsApp and SMS templates in the other languages: one variant per template and language, with the
// English entry's name, category, tags, button link and variables. None is approved (no SID, no DLT id), and they stay
// out of CATALOG so a store's Meta sync never submits them. Words: translations/<locale>.json, keyed
// "<channel>:<slug>" and "button:<slug>". Hindi outreach already exists as `<slug>_hi`, so hi.json leaves those out.

import { CATALOG, type TemplateSeed } from './catalog.js'
import bn from './translations/bn.json' with { type: 'json' }
import gu from './translations/gu.json' with { type: 'json' }
import hi from './translations/hi.json' with { type: 'json' }
import kn from './translations/kn.json' with { type: 'json' }
import ml from './translations/ml.json' with { type: 'json' }
import mr from './translations/mr.json' with { type: 'json' }
import ta from './translations/ta.json' with { type: 'json' }
import te from './translations/te.json' with { type: 'json' }

export const TRANSLATED_WORDS: Record<string, Record<string, string>> = { hi, ta, te, kn, ml, mr, bn, gu }

function blocksIn(blocks: any, body: string, label?: string) {
  if (!blocks) return blocks
  const types = Object.fromEntries(Object.entries(blocks.types ?? {}).map(([k, v]) => [k, { ...(v as object), body }]))
  const buttons = blocks.buttons?.map((b: { label: string }) => ({ ...b, label: label ?? b.label }))
  return { ...blocks, types, ...(buttons ? { buttons } : {}) }
}

function copyOf(seed: TemplateSeed, locale: string, words: Record<string, string>): TemplateSeed[] {
  const body = words[`${seed.channel}:${seed.slug}`]
  if (!body) return []
  const { dltTemplateId: _dlt, provider_ref: _ref, ...base } = seed
  const blocks = seed.channel === 'whatsapp' ? blocksIn(seed.blocks, body, words[`button:${seed.slug}`]) : seed.blocks
  return [{ ...base, locale, body, blocks }]
}

const english = CATALOG.filter(s => s.channel !== 'email' && (s.locale ?? 'en') === 'en')

export const TRANSLATIONS: TemplateSeed[] = Object.entries(TRANSLATED_WORDS).flatMap(([locale, words]) =>
  english.flatMap(seed => copyOf(seed, locale, words)))
