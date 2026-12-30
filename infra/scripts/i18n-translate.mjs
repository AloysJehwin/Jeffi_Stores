#!/usr/bin/env node
// Fills missing translations through the platform AI gateway (AI_GATEWAY_URL + AI_GATEWAY_TOKEN) on one pinned model,
// stopping at a reply from any other. Each key it writes is listed in infra/shared/i18n/review/<locale>.json until a person
// has read it. Each distinct English string goes once per locale, under a short id, with the places that show it: the
// reply may give one place another word ("Share" the button, "Share" the percentage). Indian languages get the India
// prompt, the rest a region-neutral one, and infra/shared/i18n/glossary/<code>.json fixes how terms read (its "$style", the
// form of address, goes into every prompt). A language from
// outside India is translated from a store abroad's English: the catalogs with the overlay (messages/en/intl) over them.
// Usage: node infra/scripts/i18n-translate.mjs --model <id> [--provider <slug>] [--locales ta,hi] [--namespaces common,admin.*]
//          [--new-only] [--parallel 6] [--dry-run [--price-in 2] [--price-out 10]]
// Locales: live and beta when omitted, a hidden one only by name. --new-only skips the baseline's keys; --parallel
// takes 1 to 8. --dry-run prints characters, batches and a rough cost (USD per million tokens) per language and calls
// nothing; it needs no --model.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkCatalogs } from './i18n-check.mjs'
import { gatewayChat } from './lib/ai-gateway.mjs'
import { parseMessage } from './lib/icu.mjs'
import {
  BASELINE, SOURCE_LOCALE, flatten, fromIndia, namespacesOf, readBaseline, readCatalog, readOverlay, shrinkBaseline, supportedLocales,
  treeLike, withOverlay, writeBaseline, writeCatalog,
} from './lib/i18n-catalogs.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BATCH = 40
const BATCH_CHARS = 2400
const PARALLEL = 6
// USD per million tokens in / out: the gateway's default text row (ai-gateway-service/gateway/src/pricing.ts).
const PRICE = { in: 2, out: 10 }
const reviewPath = locale => path.join(ROOT, 'infra/shared/i18n/review', `${locale}.json`)
const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x))
const count = map => [...map.values()].reduce((n, set) => n + set.size, 0)
const chars = batch => batch.reduce((n, string) => n + string.text.length, 0)
const thousands = n => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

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

/** The India prompt where the language's Intl region (config.ts) is IN, a region-neutral one otherwise. `terms`: the
 *  glossary's [English, rendering, sense] entries the batch uses; `style`: its form of address and register. */
export function systemPrompt(language, locale, { region = 'IN', terms = [], style = '' } = {}) {
  const plurals = new Intl.PluralRules(locale).resolvedOptions().pluralCategories.join(', ')
  const lines = region === 'IN'
    ? [
        `Translate the texts of the JSON object from English to ${language}, for an online store used in India.`,
        'Write what a shopper or shop keeper would naturally read: short, clear, polite, no transliteration where a common word exists.',
      ]
    : [
        `Translate the texts of the JSON object from English to ${language}, for an online store that sells in many countries.`,
        'Write what a shopper or shop keeper would naturally read: short, clear, polite, in the standard language readers in every country understand.',
        'Address the reader the way shop interfaces in this language usually do, the same way throughout. No local slang; leave amounts, units and dates as written.',
      ]
  lines.push(
    'Each value holds "text", the English, and "places", the screens and controls that show it (catalog, then key path). Translate what the text is there: a button is an action, a status agrees with the thing it describes, a question before an action speaks of what will happen.',
    'Messages use ICU MessageFormat. Keep every {placeholder} name and every <tag> exactly. Never translate them.',
    `Plural blocks use these categories for ${language}: ${plurals}; always include "other". Write the number as {count}, never "#".`,
    'Keep brand and product names, URLs, codes and currency symbols as they are. Do not add emoji.',
  )
  if (style) lines.push(style)
  if (terms.length) {
    const said = terms.map(([term, rendering, sense]) => `${JSON.stringify(term)} as ${JSON.stringify(rendering)}${sense ? ` where it means ${sense}` : ''}`).join('; ')
    lines.push(`Render these terms so, inflected as the sentence needs: ${said}.${terms.some(([, , sense]) => sense) ? ' In any other sense a term takes the word that fits there.' : ''}`)
  }
  lines.push('Reply with only a JSON object: the same keys, each with one translation. Where its places need different words, give an object instead: "*" for the usual one and, by the place\'s number counted from 0, each other one.')
  return lines.join('\n')
}

/** infra/shared/i18n/glossary/<code>.json as [term, rendering, sense] entries; none without the file. The sense, from
 *  senses.json, is what the rendering is for when the English word has a second meaning. */
export function readGlossary(root, locale) {
  const dir = path.join(root, 'infra/shared/i18n/glossary')
  const file = path.join(dir, `${locale}.json`)
  if (!fs.existsSync(file)) return []
  const terms = JSON.parse(fs.readFileSync(file, 'utf8'))
  const where = path.relative(root, file)
  if (!terms || typeof terms !== 'object' || Array.isArray(terms)) throw new Error(`${where}: a JSON object of "English term": "rendering"`)
  for (const [term, rendering] of Object.entries(terms)) {
    if (typeof rendering !== 'string' || !rendering.trim()) throw new Error(`${where}: "${term}" needs a rendering`)
  }
  const senses = fs.existsSync(path.join(dir, 'senses.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'senses.json'), 'utf8')) : {}
  for (const [term, sense] of Object.entries(senses)) {
    if (typeof sense !== 'string' || !sense.trim()) throw new Error(`senses.json: "${term}" needs a sense`)
    if (!(term in terms)) throw new Error(`senses.json: "${term}" is not a term of ${where}`)
  }
  return Object.entries(terms).filter(([term]) => !term.startsWith('$')).map(([term, rendering]) => [term, rendering, senses[term] ?? null])
}

/** The glossary's "$style": how the language addresses the reader, for every batch. Empty without one. */
export function readStyle(root, locale) {
  const file = path.join(root, 'infra/shared/i18n/glossary', `${locale}.json`)
  return fs.existsSync(file) ? String(JSON.parse(fs.readFileSync(file, 'utf8'))?.$style ?? '').trim() : ''
}

// A term as it also stands in running text: "batches", "shelves", "categories", "dispatched".
const inflected = term => {
  if (/[^aeiou]y$/i.test(term)) return `${escapeRegExp(term.slice(0, -1))}(?:y|ies|ied)`
  if (/[^f]f$/i.test(term)) return `${escapeRegExp(term.slice(0, -1))}(?:f|fs|ves)`
  return `${escapeRegExp(term)}(?:${/(?:s|x|z|ch|sh)$/i.test(term) ? 'es' : 's'}|${/e$/i.test(term) ? 'd' : 'ed'})?`
}

/** The glossary terms that occur in `texts` as whole words, in any case, in the plural or the past, a {placeholder}'s
 *  name aside: only those go into the prompt. */
export function termsIn(glossary, texts) {
  const joined = texts.join('\n').replace(/\{\w+\}/g, '')
  return glossary.filter(([term]) => new RegExp(`(?<![\\p{L}\\p{N}])${inflected(term)}(?![\\p{L}\\p{N}])`, 'iu').test(joined))
}

/** Map(text => id): the first eight hex characters of the text's hash, longer only where two texts would share one,
 *  so a string keeps its id from run to run. */
export function stringIds(texts) {
  const ids = new Map()
  const taken = new Set()
  for (const text of [...new Set(texts)].sort()) {
    const digest = crypto.createHash('sha256').update(text).digest('hex')
    let length = 8
    while (taken.has(digest.slice(0, length))) length++
    taken.add(digest.slice(0, length))
    ids.set(text, digest.slice(0, length))
  }
  return ids
}

/** Request-sized batches: at most BATCH strings and BATCH_CHARS characters of English (a longer string goes alone). */
export function batchesOf(strings, { size = BATCH, limit = BATCH_CHARS } = {}) {
  const batches = []
  let batch = []
  for (const string of strings) {
    if (batch.length && (batch.length >= size || chars(batch) + string.text.length > limit)) {
      batches.push(batch)
      batch = []
    }
    batch.push(string)
  }
  if (batch.length) batches.push(batch)
  return batches
}

/** What the model reads: each string with the places that show it, "admin.kit drive.share.share". */
export function requestOf(batch) {
  return Object.fromEntries(batch.map(({ id, text, keys }) => [id, { text, places: keys.map(([namespace, key]) => `${namespace} ${key}`) }]))
}

/** A reply's translation for each of a string's keys, null where it has none to keep: one text for them all, or an
 *  object of the usual one ("*") and the places that differ. */
export function renderingsOf({ text, keys }, reply) {
  const byPlace = reply && typeof reply === 'object'
  return keys.map((_, i) => {
    const rendering = byPlace ? (reply[i] ?? reply['*']) : reply
    return accept(text, rendering) ? rendering : null
  })
}

/** What `locale` lacks in the English trees, one entry per distinct text: { id, text, keys: [[namespace, key]] }. */
function missingStrings(locale, english, skip) {
  const byText = new Map()
  for (const [namespace, tree] of english) {
    for (const [key, text] of missingKeys(tree, readCatalog(ROOT, locale, namespace))) {
      if (!text.trim() || skip?.get(namespace)?.has(key)) continue
      byText.set(text, [...(byText.get(text) ?? []), [namespace, key]])
    }
  }
  const ids = stringIds([...byText.keys()])
  return [...byText].map(([text, keys]) => ({ id: ids.get(text), text, keys }))
}

// Reply tokens per character of English, by the script of the language's own name ("Português (Brasil)"): Latin text
// runs a little longer than English, Indian scripts take several tokens a character. Latin and Arabic are what the runs
// of 25 Dec 2026 were charged for. Sizes the estimate and maxTokens only.
export function replyTokensPerChar(label) {
  if (/^[\p{Script=Latin}\p{P}\s]+$/u.test(label)) return 0.6
  if (/\p{Script=Arabic}/u.test(label)) return 1
  if (/[\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}]/u.test(label)) return 3
  return 1.5
}

/** Rough tokens a batch sends and gets back, English at four characters a token. */
function estimate(prompt, batch, perChar) {
  const payload = JSON.stringify(requestOf(batch))
  return { in: Math.ceil((prompt.length + payload.length) / 4), out: Math.ceil(batch.length * 8 + chars(batch) * perChar) }
}

/** Runs `work` over `items`, `n` at a time; the first failure stops new work and is thrown once the rest settle. */
async function pool(items, n, work) {
  let next = 0
  let failure = null
  const worker = async () => {
    while (!failure && next < items.length) {
      const item = items[next++]
      try {
        await work(item)
      } catch (error) {
        failure ??= error
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker))
  if (failure) throw failure
}

async function translateBatch(batch, { model, provider, prompt, maxTokens }) {
  const reply = await gatewayChat({
    model,
    ...(provider ? { provider } : {}),
    modelHint: 'copy',
    jsonMode: true,
    temperature: 0.2,
    maxTokens,
    // A semantic cache hit could hand back another batch's strings, or another model's.
    noCache: true,
    messages: [
      { role: 'system', content: prompt },
      { role: 'user', content: JSON.stringify(requestOf(batch)) },
    ],
  })
  if (reply.model !== model) {
    throw new Error(`the gateway answered with model "${reply.model || 'unknown'}", not the pinned "${model}"; stopped (pin that id if it is the one you want)`)
  }
  const text = String(reply.content || '')
  let values = null
  try {
    values = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  } catch {}
  return { values, cost: Number(reply.usage?.costInr) || 0 }
}

function markForReview(locale, keys, model) {
  const file = reviewPath(locale)
  const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  for (const key of keys) current[key] = model
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(current).sort()), null, 2)}\n`)
}

/** Writes a batch's accepted translations to every key that shares the text and lists them for review; returns
 *  [written, rejected], counted in keys. */
function save(locale, batch, values, english, model) {
  const good = new Map()
  let rejected = 0
  for (const string of batch) {
    renderingsOf(string, values?.[string.id]).forEach((rendering, i) => {
      const [namespace, key] = string.keys[i]
      if (rendering === null) rejected++
      else good.set(namespace, [...(good.get(namespace) ?? []), [key, rendering]])
    })
  }
  const written = []
  for (const [namespace, entries] of good) {
    const current = readCatalog(ROOT, locale, namespace)
    writeCatalog(ROOT, locale, namespace, treeLike(english.get(namespace), { ...(current ? flatten(current) : {}), ...Object.fromEntries(entries) }))
    written.push(...entries.map(([key]) => `${namespace}.${key}`))
  }
  if (written.length) markForReview(locale, written, model)
  return [written.length, rejected]
}

/** Drops what is now translated from the baseline, so the check holds those keys to the live standard. */
function pruneBaseline() {
  if (!fs.existsSync(path.join(ROOT, BASELINE))) return
  const before = readBaseline(ROOT)
  const after = shrinkBaseline(before, checkCatalogs(ROOT).gaps)
  if (count(after) === count(before)) return
  writeBaseline(ROOT, after)
  console.log(`${BASELINE}: ${count(before) - count(after)} key(s) dropped, ${count(after)} left`)
}

function option(name) {
  const at = process.argv.indexOf(name)
  const value = at === -1 ? undefined : process.argv[at + 1]
  return value === undefined || value.startsWith('--') ? null : value.split(',').filter(Boolean)
}

/** The English namespaces `wanted` names, where `admin.*` takes every one under admin; all of them when omitted. */
function pickNamespaces(wanted) {
  const all = namespacesOf(ROOT, SOURCE_LOCALE)
  if (!wanted) return all
  const picked = wanted.flatMap(name => {
    const hits = name.endsWith('*') ? all.filter(n => n.startsWith(name.slice(0, -1))) : all.filter(n => n === name)
    if (!hits.length) throw new Error(`no English catalog matches "${name}"`)
    return hits
  })
  return [...new Set(picked)]
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const model = option('--model')?.[0] ?? (dryRun ? 'any model' : null)
  if (!model) throw new Error('pin the model: --model <id>, a text model the gateway lists (GET /v1/providers); a reply from any other model stops the run')
  const provider = option('--provider')?.[0] ?? null
  const parallel = Math.min(8, Math.max(1, Number(option('--parallel')?.[0]) || PARALLEL))
  const price = { in: Number(option('--price-in')?.[0] ?? PRICE.in), out: Number(option('--price-out')?.[0] ?? PRICE.out) }
  const all = supportedLocales(ROOT).filter(l => l.code !== SOURCE_LOCALE)
  const named = option('--locales') ?? option('--locale')
  for (const code of named ?? []) if (!all.some(l => l.code === code)) throw new Error(`"${code}" is not a locale in infra/shared/i18n/src/config.ts`)
  const locales = all.filter(l => (named ? named.includes(l.code) : l.status !== 'hidden'))
  const english = new Map(pickNamespaces(option('--namespaces') ?? option('--namespace')).map(n => [n, readCatalog(ROOT, SOURCE_LOCALE, n)]))
  const neutral = new Map([...english].map(([n, tree]) => [n, withOverlay(tree, readOverlay(ROOT, n))]))
  const skip = process.argv.includes('--new-only') ? readBaseline(ROOT) : null

  if (dryRun) console.log(`${model}: rough estimate at ${price.in} / ${price.out} USD per million tokens in / out; a run is charged what its replies cost`)
  const jobs = []
  const planned = new Map()
  let total = 0
  for (const locale of locales) {
    const strings = missingStrings(locale.code, fromIndia(locale) ? english : neutral, skip)
    if (!strings.length) continue
    const glossary = readGlossary(ROOT, locale.code)
    const style = readStyle(ROOT, locale.code)
    const region = locale.intl ? (new Intl.Locale(locale.intl).region ?? null) : null
    const perChar = replyTokensPerChar(locale.label)
    const batches = batchesOf(strings).map((batch, i, list) => {
      const prompt = systemPrompt(locale.english, locale.code, { region, style, terms: termsIn(glossary, batch.map(string => string.text)) })
      return { locale: locale.code, batch, prompt, tokens: estimate(prompt, batch, perChar), label: `${locale.code} batch ${i + 1}/${list.length}` }
    })
    const keys = strings.reduce((n, string) => n + string.keys.length, 0)
    const source = fromIndia(locale) ? "India's English" : "a store abroad's English"
    const summary = `${locale.code}: ${keys} missing key(s), ${strings.length} distinct string(s), ${thousands(chars(strings))} chars of ${source}, ${batches.length} batch(es)`
    jobs.push(...batches)
    if (!dryRun) {
      console.log(summary)
      continue
    }
    const tokens = batches.reduce((sum, b) => ({ in: sum.in + b.tokens.in, out: sum.out + b.tokens.out }), { in: 0, out: 0 })
    const cost = (tokens.in * price.in + tokens.out * price.out) / 1e6
    total += cost
    console.log(`${summary}, ~${thousands(tokens.in)} tokens in, ~${thousands(tokens.out)} out, ~${cost.toFixed(2)} USD`)
    const plan = strings.map(string => string.id).join()
    if (planned.has(plan)) {
      console.log(`  the same batches as ${planned.get(plan)}`)
      continue
    }
    planned.set(plan, locale.code)
    batches.forEach(({ batch }, i) => {
      const namespaces = [...new Set(batch.flatMap(string => string.keys.map(([namespace]) => namespace)))]
      console.log(`  batch ${i + 1}: ${batch.length} string(s), ${chars(batch)} chars (${namespaces.join(', ')})`)
    })
  }
  if (dryRun) return console.log(`total: ${jobs.length} batch(es), ~${total.toFixed(2)} USD`)
  if (!jobs.length) return console.log('nothing to translate')

  let written = 0
  let rejected = 0
  let spent = 0
  try {
    await pool(jobs, parallel, async ({ locale, batch, prompt, tokens, label }) => {
      const maxTokens = Math.min(16_000, Math.max(4_000, tokens.out * 2))
      const { values, cost } = await translateBatch(batch, { model, provider, prompt, maxTokens })
      const [ok, bad] = save(locale, batch, values, english, model)
      written += ok
      rejected += bad
      spent += cost
      console.log(`  ${label}: ${ok} written${bad ? `, ${bad} rejected` : ''}${values ? '' : ' (the reply was not JSON)'}`)
    })
  } finally {
    console.log(`${written} key(s) written; the gateway charged ${spent.toFixed(2)} INR`)
    if (rejected) console.log(`${rejected} translation(s) rejected (placeholders or syntax); run again or write them by hand`)
    if (written) pruneBaseline()
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message)
    process.exit(1)
  })
}
