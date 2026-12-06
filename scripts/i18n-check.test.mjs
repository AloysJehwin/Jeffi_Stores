// node --test scripts/i18n-check.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkCatalogs, checkUsage, pendingReview, scanSources } from './i18n-check.mjs'
import { accept, missingKeys, systemPrompt } from './i18n-translate.mjs'
import { parseMessage } from './lib/icu.mjs'
import { treeLike } from './lib/i18n-catalogs.mjs'

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-'))
  const config = "export const LOCALE_INFO = {\n  en: { label: 'English', english: 'English', dir: 'ltr' },\n  ta: { label: 'T', english: 'Tamil', dir: 'ltr' },\n} as const\n"
  for (const [file, content] of Object.entries({ 'packages/i18n/src/config.ts': config, ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content))
  }
  return root
}
const EN = 'packages/i18n/messages/en/common.json'
const TA = 'packages/i18n/messages/ta/common.json'

test('reads arguments, plurals and tags', () => {
  const parsed = parseMessage("{count, plural, one {{count} <b>item</b>} other {{count} items}} for {name}, don't wait")
  assert.deepEqual([...parsed.args].sort(), ['count', 'name'])
  assert.deepEqual([...parsed.tags], ['b'])
  assert.deepEqual(parsed.errors, [])
})

test('rejects broken or disallowed syntax', () => {
  for (const bad of ['{a', 'a}', '{n, plural, one {x}}', '{n, plural, other {#}}', '{n, number}', '<b>x', '{x, what}']) {
    assert.ok(parseMessage(bad).errors.length, bad)
  }
})

test('passes matching catalogs and warns about gaps', () => {
  const root = repo({ [EN]: { hello: 'Hi {name}', bye: 'Bye' }, [TA]: { hello: 'வணக்கம் {name}' } })
  const result = checkCatalogs(root)
  assert.deepEqual(result.errors, [])
  assert.match(result.warnings[0], /1 untranslated \(bye\)/)
  assert.equal(checkCatalogs(root, { strict: true }).errors.length, 1)
})

test('fails on extra keys, changed placeholders and unknown locales', () => {
  const root = repo({
    [EN]: { hello: 'Hi {name}' },
    [TA]: { hello: 'வணக்கம் {naam}', extra: 'x' },
    'packages/i18n/messages/zz/common.json': {},
  })
  const text = checkCatalogs(root).errors.join('\n')
  assert.match(text, /placeholders naam, English has name/)
  assert.match(text, /"extra" is not in English/)
  assert.match(text, /zz: not a locale/)
})

test('finds keys code asks for', () => {
  const source = [
    "const t = useTranslations('storefront.chrome')",
    "    t('cart.label'); t(`nav.${key}`); t('cart.gone')",
    '    return <button aria-label="Hard coded">Plain words</button>',
  ].join('\n')
  const scan = scanSources([{ path: 'a.tsx', text: source }])
  assert.deepEqual(scan.used.map(u => u.key), ['storefront.chrome.cart.label', 'storefront.chrome.cart.gone'])
  assert.ok(scan.prefixes.has('storefront.chrome.nav'))
  assert.equal(scan.hardcoded.length, 2)
  const keys = new Map(['storefront.chrome.cart.label', 'storefront.chrome.nav.home', 'common.unused'].map(k => [k, 'f']))
  const usage = checkUsage(keys, scan)
  assert.equal(usage.errors.length, 1)
  assert.match(usage.warnings.at(-1), /common\.unused/)
})

test('translation keeps only what parses and matches', () => {
  assert.deepEqual(missingKeys({ a: 'A', b: { c: 'C' } }, { a: 'x' }), [['b.c', 'C']])
  assert.equal(accept('Hi {name}', 'नमस्ते {name}'), true)
  assert.equal(accept('Hi {name}', 'नमस्ते'), false)
  assert.equal(accept('Hi', ''), false)
  assert.match(systemPrompt('Tamil', 'ta'), /one, other/)
  assert.deepEqual(treeLike({ a: 'A', b: { c: 'C' } }, { 'b.c': 'x' }), { b: { c: 'x' } })
})

test('reports machine translations nobody has read', () => {
  const root = repo({ 'packages/i18n/review/ta.json': { 'common.a': 'model' } })
  assert.match(pendingReview(root)[0], /1 machine translation/)
})
