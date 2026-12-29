// node --test infra/scripts/check-store-locale.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { AREAS, check, findOffences, isScanned, parseAllowlists, prune } from './lib/store-locale.mjs'

const rules = (kind, lines) => findOffences(kind, lines.join('\n')).map(o => [o.line, o.rule])

test('money: rupee signs, INR, en-IN and formatINR-style helpers', () => {
  assert.deepEqual(rules('money', [
    "const label = `₹${total}`",
    "const sign = '\\u20B9'",
    "const html = '&#8377;'",
    'const old = `Rs. ${n}`',
    "const p = 'Rs.'",
    "const c = { currency: 'INR' }",
    'return formatINR(x)',
    'const r = toRupees(paise)',
    "n.toLocaleString('en-IN')",
  ]), [[1, 'rupee'], [2, 'rupee'], [3, 'rupee'], [4, 'rupee'], [5, 'rupee'], [6, 'inr'], [7, 'format-inr'], [8, 'format-inr'], [9, 'en-in']])
})

test('money: leaves region-driven code, other words and comments alone', () => {
  assert.deepEqual(rules('money', [
    'const c = { currency: region.currency }',
    'const RsLabel = 1',
    "const word = 'rupee'",
    "n.toLocaleString('en-US')",
    'formatMoney(amount, { currency })',
    '// prices were ₹ before',
    ' * ₹ in the JSDoc',
    '{/* ₹ in JSX */}',
    "const v = 'INRX'",
  ]), [])
})

test('time: Kolkata, +05:30, 330-minute maths, the SQL literal and IST labels', () => {
  assert.deepEqual(rules('time', [
    "SELECT created_at AT TIME ZONE 'Asia/Kolkata'",
    "timeZone: 'Asia/Kolkata'",
    "const tz = 'Asia/Calcutta'",
    "new Date(`${d}T00:00:00+05:30`)",
    "const off = '+0530'",
    'const ms = 330 * 60 * 1000',
    'const s = 5.5 * 3600',
    'const IST_OFFSET_MIN = 330',
    'if (d.getTimezoneOffset() === -330) return',
    'label: `${friday} IST`',
    "now() AT TIME ZONE 'IST'",
  ]), [[1, 'at-time-zone'], [2, 'asia-kolkata'], [3, 'asia-kolkata'], [4, 'offset'], [5, 'offset'], [6, 'ist-minutes'],
    [7, 'ist-minutes'], [8, 'ist-minutes'], [9, 'ist-minutes'], [10, 'ist'], [11, 'at-time-zone']])
})

test('time: leaves the store zone, other offsets and lookalikes alone', () => {
  assert.deepEqual(rules('time', [
    'timeZone: region.timeZone',
    "now() AT TIME ZONE public.store_tz()",
    "now() AT TIME ZONE 'UTC'",
    'parts.push(String(new Date().getTimezoneOffset()))',
    'const t = 330 * SEC',
    "const zip = '+05:300'",
    'const LIST = []',
    '// 05:30 IST is UTC midnight',
  ]), [])
})

const I18N = "import { createFormatters, formatDate as day, formatMoney, TIME_ZONE } from '@jeffi/i18n'"

test('formatters that name no zone or currency fall back to India', () => {
  const src = [
    I18N,
    "day(o.at, locale, { day: 'numeric' })",
    "day(o.at, locale, { day: 'numeric' }, zone)",
    "day(o.at, locale, { dateStyle: 'medium', timeZone: 'UTC' })",
    'const a = <b>{day(',
    "  pick(o, '),'),",
    '  `${locale}, ${zone}`,',
    ')}</b>',
    'formatMoney(total)',
    'formatMoney(sum(a, b), { fractionDigits: 0 })',
    'formatMoney(total, { currency, fractionDigits: 0 })',
    'formatMoney(total, { ...money })',
    'formatMoney(total, options)',
    'const f = createFormatters(await getLocale())',
    'createFormatters(locale, { timeZone, currency })',
    'fmt.formatDate(x)',
    '// day(x)',
  ]
  assert.deepEqual(rules('time', src), [[2, 'india-default'], [5, 'india-default'], [14, 'india-default']])
  assert.deepEqual(rules('money', src), [[9, 'india-default'], [10, 'india-default'], [14, 'india-default']])
})

test('other modules’ formatters are not the shared ones', () => {
  assert.deepEqual(rules('time', ["import { formatDate } from '@/lib/shared/format'", 'formatDate(x)']), [])
  assert.deepEqual(rules('money', ["import type { Formatters } from '@jeffi/i18n'", 'formatMoney(x)']), [])
})

test('scans store code only', () => {
  for (const f of [
    'infra/shared/store-core/src/lib/orders/totals.ts',
    'admin-service/src/app/(admin)/admin/orders/page.tsx',
    'storefront-service/next.config.mjs',
    'controller-service/src/app/(ecom)/ecom/pricing/page.tsx',
    'mobile-service/client/src/api/storeConfig.ts',
  ]) assert.equal(isScanned(f), true, f)
  for (const f of [
    'storefront-service/tests/api/store-config/route.test.ts',
    'infra/shared/store-core/integration-tests/ui/i18n/IntlProvider.test.tsx',
    'infra/shared/store-core/src/lib/x.test.ts',
    'admin-service/database/functions.sql',
    'infra/shared/i18n/messages/en/storefront.json',
    'infra/scripts/check-store-money.mjs',
    'infra/deploy/k8s/gen-cronjobs.ts',
    'eslint.config.mjs',
    'storefront-service/public/sw.js',
    'infra/shared/i18n/src/config.ts',
    'infra/shared/pricing/src/plans.ts',
    'infra/shared/store-core/src/lib/billing/wallet.ts',
    'controller-service/src/lib/billing/invoice.ts',
    'controller-service/src/app/api/(ecom)/ecom/wallet/topup/route.ts',
    'controller-service/src/lib/outreach/prompt.ts',
    'controller-service/src/app/(controller)/controller/workflows/OutreachListsClient.tsx',
  ]) assert.equal(isScanned(f), false, f)
})

test('parses one file per area; checks and reasons', () => {
  const { entries, errors } = parseAllowlists({
    storefront: '# header\n\na.ts money\nb.ts money time  # sweep later\n',
    'india-only': 'c.ts time  # India-only: GST\n',
  })
  assert.deepEqual(errors, [])
  assert.deepEqual([...entries.money.keys()], ['a.ts', 'b.ts'])
  assert.deepEqual([...entries.time.keys()], ['b.ts', 'c.ts'])
  assert.equal(entries.time.get('c.ts').area, 'india-only')
  assert.equal(AREAS.length, 18)
})

test('rejects unknown areas, unreasoned India-only lines, duplicates and bad check tags', () => {
  const { errors } = parseAllowlists({
    misc: 'a.ts money\n',
    'india-only': 'b.ts money\n',
    storefront: 'c.ts\nd.ts money money\ne.ts money\n',
    other: 'e.ts money time\n',
  })
  assert.equal(errors.length, 5)
  assert.match(errors[0], /misc\.txt: not an area/)
  assert.match(errors[1], /india-only\.txt:1: "b\.ts" needs a reason/)
  assert.match(errors[2], /storefront\.txt:1: "c\.ts" names no check/)
  assert.match(errors[3], /storefront\.txt:2: "d\.ts" repeats a check/)
  assert.match(errors[4], /other\.txt:1: "e\.ts" is already listed for money in storefront\.txt/)
})

const repo = {
  'infra/shared/store-core/src/lib/a.ts': "export const a = '₹'",
  'infra/shared/store-core/src/lib/b.ts': "export const b = 'INR'\nconst z = 'Asia/Kolkata'",
  'infra/shared/store-core/src/lib/clean.ts': 'export const c = 1',
  'infra/shared/store-core/src/lib/a.test.ts': "expect(x).toBe('₹1')",
}
const run = (kind, texts, files = Object.keys(repo)) => check({ kind, files, read: f => repo[f], texts })

test('a new offender fails; a listed one passes', () => {
  const texts = { storefront: 'infra/shared/store-core/src/lib/b.ts money time\n' }
  const money = run('money', texts)
  assert.deepEqual(money.offenders.map(o => [o.file, o.line, o.rule]), [['infra/shared/store-core/src/lib/a.ts', 1, 'rupee']])
  assert.deepEqual(money.stale, [])
  assert.deepEqual(run('time', texts).offenders, [])
})

test('a listing for one check does not cover the other', () => {
  const { offenders } = run('time', { storefront: 'infra/shared/store-core/src/lib/b.ts money\n' })
  assert.deepEqual(offenders.map(o => [o.file, o.rule]), [['infra/shared/store-core/src/lib/b.ts', 'asia-kolkata']])
})

test('entries for clean, deleted or unscanned files are stale', () => {
  const texts = {
    storefront: 'infra/shared/store-core/src/lib/a.ts money\ninfra/shared/store-core/src/lib/b.ts money\n',
    other: 'infra/shared/store-core/src/lib/clean.ts money\ninfra/shared/store-core/src/lib/gone.ts money\ninfra/shared/store-core/src/lib/a.test.ts money\n',
  }
  const { offenders, stale } = run('money', texts)
  assert.deepEqual(offenders, [])
  assert.deepEqual(stale.map(s => [s.area, s.line, s.path]), [
    ['other', 1, 'infra/shared/store-core/src/lib/clean.ts'],
    ['other', 2, 'infra/shared/store-core/src/lib/gone.ts'],
    ['other', 3, 'infra/shared/store-core/src/lib/a.test.ts'],
  ])
})

test('prune drops only the stale check, keeps reasons and comments, never adds', () => {
  const texts = {
    other: '# head\ninfra/shared/store-core/src/lib/clean.ts money time  # decided later\ninfra/shared/store-core/src/lib/a.ts money\n',
    storefront: '# untouched\n',
  }
  const { stale } = run('money', texts)
  assert.deepEqual(stale.map(s => s.path), ['infra/shared/store-core/src/lib/clean.ts'])
  const next = prune({ kind: 'money', stale, texts })
  assert.equal(next.other, '# head\ninfra/shared/store-core/src/lib/clean.ts time  # decided later\ninfra/shared/store-core/src/lib/a.ts money\n')
  assert.equal(next.storefront, texts.storefront)
  const timeStale = run('time', next).stale
  assert.equal(prune({ kind: 'time', stale: timeStale, texts: next }).other, '# head\ninfra/shared/store-core/src/lib/a.ts money\n')
})
