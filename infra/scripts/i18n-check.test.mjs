// node --test infra/scripts/i18n-check.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkCatalogs, checkUsage, coverage, pendingReview, scanSources } from './i18n-check.mjs'
import { accept, missingKeys, readGlossary, readStyle, renderingsOf, replyTokensPerChar, requestOf, systemPrompt, termsIn } from './i18n-translate.mjs'
import { parseMessage } from './lib/icu.mjs'
import { fromIndia, indianTermsIn, treeLike, withOverlay } from './lib/i18n-catalogs.mjs'

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-'))
  const config = "export const LOCALE_INFO = {\n  en: { label: 'English', english: 'English', dir: 'ltr' },\n  ta: { label: 'T', english: 'Tamil', dir: 'ltr' },\n} as const\n"
  for (const [file, content] of Object.entries({ 'infra/shared/i18n/src/config.ts': config, ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content))
  }
  return root
}
const EN = 'infra/shared/i18n/messages/en/common.json'
const TA = 'infra/shared/i18n/messages/ta/common.json'
const OVERLAY = 'infra/shared/i18n/messages/en/intl/common.json'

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

test('a beta locale\'s gaps are one warning, a live locale\'s new gap an error', () => {
  const config = "export const LOCALE_INFO = {\n  en: { label: 'English', english: 'English', status: 'live', dir: 'ltr' },\n  ta: { label: 'T', english: 'Tamil', status: 'live', dir: 'ltr' },\n  de: { label: 'Deutsch', english: 'German', status: 'beta', dir: 'ltr' },\n} as const\n"
  const root = repo({ 'infra/shared/i18n/src/config.ts': config, [EN]: { hello: 'Hi', bye: 'Bye' }, [TA]: { hello: 'வணக்கம்' }, 'infra/shared/i18n/messages/de/common.json': {} })
  const result = checkCatalogs(root)
  assert.equal(result.errors.length, 1)
  assert.match(result.errors[0], /ta\/common\.json: 1 untranslated in a live locale/)
  assert.deepEqual(result.warnings.filter(w => /\/de/.test(w)), ['infra/shared/i18n/messages/de: beta, 2 of 2 texts untranslated (node infra/scripts/i18n-check.mjs --coverage)'])
  const de = coverage(root).find(l => l.code === 'de')
  assert.deepEqual([de.status, de.shopper, de.all], ['beta', [0, 2], [0, 2]])
  assert.deepEqual(coverage(root).find(l => l.code === 'ta').all, [1, 2])
})

test('fails on extra keys, changed placeholders and unknown locales', () => {
  const root = repo({
    [EN]: { hello: 'Hi {name}' },
    [TA]: { hello: 'வணக்கம் {naam}', extra: 'x' },
    'infra/shared/i18n/messages/zz/common.json': {},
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
  const root = repo({ 'infra/shared/i18n/review/ta.json': { 'common.a': 'model' } })
  assert.match(pendingReview(root)[0], /1 machine translation/)
})

test('takes an overlay that only rewords English keys', () => {
  const root = repo({ [EN]: { tax: 'Incl. GST', pin: 'Enter a valid {digits}-digit pincode' }, [OVERLAY]: { tax: 'Incl. tax', pin: 'Enter a valid {digits}-digit postcode' } })
  assert.deepEqual(checkCatalogs(root).errors, [])
})

test('refuses an overlay key English lacks, other placeholders or tags, an empty text and Indian terms', () => {
  const root = repo({
    [EN]: { hi: 'Hi <b>{name}</b>', tax: 'Incl. GST', gstin: 'GSTIN {gstNumber}', blank: 'Blank' },
    [OVERLAY]: { hi: 'Hello {person}', extra: 'x', tax: 'Incl. GST', gstin: 'Tax ID {gstNumber}', blank: ' ' },
    'infra/shared/i18n/messages/en/intl/nope.json': { a: 'b' },
  })
  const text = checkCatalogs(root).errors.join('\n')
  assert.match(text, /"extra" is not in English/)
  assert.match(text, /placeholders person, English has name/)
  assert.match(text, /tags none, English has b/)
  assert.match(text, /"tax" names GST/)
  assert.doesNotMatch(text, /"gstin" names/)
  assert.match(text, /"blank" is empty/)
  assert.match(text, /intl\/nope\.json: no English catalog/)
})

test('names the Indian terms a text holds, not its placeholders or tags', () => {
  assert.deepEqual(indianTermsIn('Pay ₹{amount} by UPI to +91 98765 43210'), ['UPI', '₹', '+91'])
  assert.deepEqual(indianTermsIn('Delivery across India, enter your PIN code'), ['India', 'pincode'])
  assert.deepEqual(indianTermsIn('{gstNumber} <gst>x</gst> cash on delivery, PIN, postcode, tax'), [])
})

test('translates a language from outside India from the overlay English', () => {
  assert.deepEqual(withOverlay({ a: { tax: 'Incl. GST', cart: 'Cart' } }, { a: { tax: 'Incl. tax', x: 'y' } }), { a: { tax: 'Incl. tax', cart: 'Cart' } })
  assert.deepEqual([fromIndia({ intl: 'ta-IN' }), fromIndia({ intl: 'de-DE' }), fromIndia({ intl: null })], [true, false, false])
})

test('a text goes out with its places, and a place may get its own word', () => {
  const share = { id: 'a1', text: 'Share', keys: [['admin.kit', 'drive.share.share'], ['admin.analytics', 'share']] }
  assert.deepEqual(requestOf([share]), { a1: { text: 'Share', places: ['admin.kit drive.share.share', 'admin.analytics share'] } })
  assert.deepEqual(renderingsOf(share, 'Teilen'), ['Teilen', 'Teilen'])
  assert.deepEqual(renderingsOf(share, { '*': 'Teilen', 1: 'Anteil' }), ['Teilen', 'Anteil'])
  assert.deepEqual(renderingsOf(share, { 1: 'Anteil' }), [null, 'Anteil'])
  assert.deepEqual(renderingsOf(share, undefined), [null, null])
  const left = { id: 'b2', text: '{count} left', keys: [['admin.kit', 'a'], ['admin.kit', 'b']] }
  assert.deepEqual(renderingsOf(left, { '*': 'noch {count}', 0: 'noch {n}' }), [null, 'noch {count}'])
  assert.match(systemPrompt('German', 'de', { region: 'DE' }), /"places"/)
})

test('the estimate goes by the script of a language\'s own name, brackets or not', () => {
  assert.equal(replyTokensPerChar('Português (Brasil)'), replyTokensPerChar('Deutsch'))
  const [latin, arabic, hindi, tamil] = ['Español', 'العربية', 'हिन्दी', 'தமிழ்'].map(replyTokensPerChar)
  assert.ok(latin < arabic && arabic < hindi && hindi < tamil)
})

test('a glossary\'s $style goes into every prompt, its terms only where the batch uses them', () => {
  const root = repo({ 'infra/shared/i18n/glossary/de.json': { $style: 'Address the shopper with "Sie".', cart: 'Warenkorb', 'incl. VAT': 'inkl. MwSt.', PayPal: 'PayPal' } })
  const glossary = readGlossary(root, 'de')
  assert.deepEqual(glossary.map(([term]) => term), ['cart', 'incl. VAT', 'PayPal'])
  assert.equal(readStyle(root, 'de'), 'Address the shopper with "Sie".')
  assert.equal(readStyle(root, 'fr'), '')
  const terms = termsIn(glossary, ['Your Cart', 'Price incl. VAT'])
  assert.deepEqual(terms.map(([term]) => term), ['cart', 'incl. VAT'])
  assert.deepEqual(termsIn(glossary, ['Abandoned carts']).map(([term]) => term), ['cart'])
  assert.deepEqual(termsIn(glossary, ['A cartoon', '{cart} saved']), [])
  const forms = [['batch', ''], ['shelf', ''], ['category', ''], ['dispatch', ''], ['staff', ''], ['store', '']]
  assert.deepEqual(termsIn(forms, ['3 batches on 2 shelves', 'Categories', 'Dispatched']).map(([term]) => term), ['batch', 'shelf', 'category', 'dispatch'])
  const prompt = systemPrompt('German', 'de', { region: 'DE', style: readStyle(root, 'de'), terms })
  assert.match(prompt, /sells in many countries/)
  assert.match(prompt, /"Sie"/)
  assert.match(prompt, /"cart" as "Warenkorb"/)
  assert.doesNotMatch(prompt, /PayPal/)
})

test('a term with a second meaning goes to the model with the sense its rendering is for', () => {
  const de = { 'infra/shared/i18n/glossary/de.json': { plan: 'Tarif', cart: 'Warenkorb' } }
  const glossary = readGlossary(repo({ ...de, 'infra/shared/i18n/glossary/senses.json': { plan: "the store's subscription" } }), 'de')
  const prompt = systemPrompt('German', 'de', { region: 'DE', terms: termsIn(glossary, ['Plan and cart']) })
  assert.match(prompt, /"plan" as "Tarif" where it means the store's subscription; "cart" as "Warenkorb"\. In any other sense/)
  assert.doesNotMatch(systemPrompt('German', 'de', { region: 'DE', terms: termsIn(glossary, ['Cart']) }), /any other sense/)
  assert.throws(() => readGlossary(repo({ ...de, 'infra/shared/i18n/glossary/senses.json': { plans: 'a typo' } }), 'de'), /"plans" is not a term/)
})

test('the shipped glossaries hold the same shop and merchant terms, a form of address and the names that stay', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
  const terms = readGlossary(root, 'es').map(([term]) => term)
  assert.ok(terms.length >= 150 && terms.length <= 200, `${terms.length} terms`)
  for (const code of ['es', 'pt', 'fr', 'de', 'id', 'ar']) {
    const glossary = readGlossary(root, code)
    assert.deepEqual(glossary.map(([term]) => term), terms, code)
    assert.ok(readStyle(root, code), `${code}: no $style`)
    for (const name of ['Jeffi', 'PayPal', 'SEPA']) assert.equal(Object.fromEntries(glossary)[name], name, `${code}: ${name}`)
  }
})
