#!/usr/bin/env node
// Fills missing translations through the platform AI gateway (AI_GATEWAY_URL + AI_GATEWAY_TOKEN). Every key it writes
// is listed in packages/i18n/review/<locale>.json until a person has read it and removed it from there.
// Usage: node scripts/i18n-translate.mjs [--locale ta,hi] [--namespace common] [--dry-run]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gatewayChat } from './lib/ai-gateway.mjs'
import { parseMessage } from './lib/icu.mjs'
import {
  SOURCE_LOCALE, catalogPath, flatten, namespacesOf, readCatalog, supportedLocales, treeLike, writeCatalog,
} from './lib/i18n-catalogs.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BATCH = 40
const reviewPath = locale => path.join(ROOT, 'packages/i18n/review', `${locale}.json`)
const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x))

export function missingKeys(english, translated) {
  const source = flatten(english)
  const own = translated ? flatten(translated) : {}
  return Object.entries(source).filter(([key]) => !own[key])
}

/** Keeps a translation only when it parses and carries English's placeholders and tags. */
export function accept(source, translation) {
  if (typeof translation !== 'string' || !translation.trim()) return false
  const expected = parseMessage(source)
  const got = parseMessage(translation)
  return !got.errors.length && same(got.args, expected.args) && same(got.tags, expected.tags)
}

export function systemPrompt(language, locale) {
  const plurals = new Intl.PluralRules(locale).resolvedOptions().pluralCategories.join(', ')
  return [
    `Translate the values of the JSON object from English to ${language}, for an online store used in India.`,
    'Write what a shopper or shop keeper would naturally read: short, clear, polite, no transliteration where a common word exists.',
    'Messages use ICU MessageFormat. Keep every {placeholder} name and every <tag> exactly. Never translate them.',
    `Plural blocks use these categories for ${language}: ${plurals}; always include "other". Write the number as {count}, never "#".`,
    'Keep brand and product names, URLs, codes and currency symbols as they are. Do not add emoji.',
    'Reply with only a JSON object with the same keys.',
  ].join('\n')
}

async function translateBatch(language, locale, batch) {
  const reply = await gatewayChat({
    modelHint: 'copy',
    jsonMode: true,
    temperature: 0.2,
    messages: [
      { role: 'system', content: systemPrompt(language, locale) },
      { role: 'user', content: JSON.stringify(Object.fromEntries(batch)) },
    ],
  })
  const text = String(reply.content || '')
  return { values: JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)), model: reply.model || 'unknown' }
}

function markForReview(locale, keys, model) {
  const file = reviewPath(locale)
  const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  for (const key of keys) current[key] = model
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(current).sort()), null, 2)}\n`)
}

function option(name) {
  const at = process.argv.indexOf(name)
  return at === -1 ? null : (process.argv[at + 1] ?? '').split(',').filter(Boolean)
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const locales = supportedLocales(ROOT).filter(l => l.code !== SOURCE_LOCALE)
  const wanted = option('--locale')
  const namespaces = option('--namespace') ?? namespacesOf(ROOT, SOURCE_LOCALE)
  let rejected = 0
  for (const { code, english: language } of locales.filter(l => !wanted || wanted.includes(l.code))) {
    for (const namespace of namespaces) {
      const english = readCatalog(ROOT, SOURCE_LOCALE, namespace)
      if (!english) throw new Error(`no English catalog "${namespace}"`)
      const translated = readCatalog(ROOT, code, namespace)
      const missing = missingKeys(english, translated)
      if (!missing.length) continue
      console.log(`${catalogPath(code, namespace)}: ${missing.length} missing`)
      if (dryRun) continue
      for (let start = 0; start < missing.length; start += BATCH) {
        const batch = missing.slice(start, start + BATCH)
        const { values, model } = await translateBatch(language, code, batch)
        const good = batch.filter(([key, source]) => accept(source, values[key])).map(([key]) => [key, values[key]])
        rejected += batch.length - good.length
        const current = readCatalog(ROOT, code, namespace)
        writeCatalog(ROOT, code, namespace, treeLike(english, { ...(current ? flatten(current) : {}), ...Object.fromEntries(good) }))
        markForReview(code, good.map(([key]) => `${namespace}.${key}`), model)
      }
    }
  }
  if (rejected) console.log(`${rejected} translation(s) rejected (placeholders or syntax); run again or write them by hand`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message)
    process.exit(1)
  })
}
