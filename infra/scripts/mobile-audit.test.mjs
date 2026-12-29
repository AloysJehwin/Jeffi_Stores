// node --test infra/scripts/mobile-audit.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyExceptions, audit, compare, exitCode, findings, nextLimits, overLimits, parseExceptions, topRows } from './mobile-audit.mjs'

const control = o => ({ kind: 'button', h: 32, w: 120, x: 16, right: 239, y: 700, tap: [120, 32], font: 16, text: 'Save', boxed: true, layer: 'page', cls: '', at: 'main > form', inline: false, disabled: false, ...o })
const block = o => ({ x: 16, right: 16, top: 200, bottom: 300, pad: [16, 16, 16], radius: 12, nested: 0, cls: 'card', text: 'Orders', ...o })
const share = control({ kind: 'icon', w: 32, x: 279, right: 60, y: 60, tap: [32, 32], text: 'Share' })
const exporter = control({ kind: 'icon', w: 32, x: 323, right: 16, y: 60, tap: [32, 32], text: 'Export' })
const search = control({ kind: 'field', w: 263, x: 16, right: 96, y: 140, tap: [263, 32], text: 'Search orders' })
const terms = control({ kind: 'link', boxed: false, inline: true, h: 18, w: 60, tap: [60, 18], text: 'terms', y: 900 })

// A page that keeps every rule: a title after its icon, two header buttons centred on its line, a search field that
// fills its line, blocks on the page edge 16 apart.
const page = (audit = {}, result = {}) => ({
  path: '/orders', width: 375, status: 200, overflowX: null, wide: [], height: 1400, file: 'orders-375.png', ...result,
  audit: {
    vw: 375, height: 1400, h1: { x: 68, y: 64, size: 20, text: 'Orders' },
    controls: [share, exporter, search, terms],
    rows: [{ y: 140, layer: 'page', h: [32, 32], text: ['Search orders', 'Filter'], right: 16, left: 16, at: 'main > div' }],
    blocks: [block(), block({ top: 316, bottom: 500, text: 'Totals' })],
    cards: [], bare: [], small: { 11: 4 }, bars: [], ...audit,
  },
})
const chip = o => ({ y: 66, h: 22, x: 100, w: 80, text: 'Waiting', layer: 'page', at: 'header', ...o })
const note = o => ({ y: 300, h: 80, lines: 4, close: false, role: 'note', text: 'Handed over by the assistant', at: 'main > div', cls: 'bg-amber-50', ...o })
const clean = page()
const plus = (key, ...items) => page({ [key]: [...clean.audit[key], ...items] })
const rules = (r, accepted) => findings(r, accepted).map(f => f.rule)

test('a page that keeps the standard has no findings', () => {
  assert.deepEqual(findings(clean), [])
})

test('each rule catches its own break and nothing else', () => {
  const cases = {
    height: plus('controls', control({ h: 36, tap: [120, 36] })),
    tap: plus('controls', control({ kind: 'link', boxed: false, h: 20, w: 60, tap: [60, 20], text: 'Help' })),
    cut: plus('controls', control({ cut: 41 })),
    row: plus('rows', { y: 700, layer: 'page', h: [44, 32], text: ['Save', 'Cancel'], right: 16, left: 16, at: 'main > form' }),
    edge: page({ blocks: [block({ x: 12 }), clean.audit.blocks[1]] }),
    gap: page({ blocks: [block(), block({ top: 324, bottom: 500 })] }),
    radius: page({ blocks: [block({ radius: 8 }), clean.audit.blocks[1]] }),
    pad: page({ blocks: [block({ pad: [12, 12, 16] }), clean.audit.blocks[1]] }),
    nested: page({ blocks: [block({ nested: 1 }), clean.audit.blocks[1]] }),
    text: page({ small: { 0: 2, 10: 3, 11: 4 } }),
    'field-text': plus('controls', control({ kind: 'field', w: 343, font: 14, text: 'Name' })),
    'header-buttons': plus('controls', control({ kind: 'icon', w: 32, x: 235, right: 104, y: 60, tap: [32, 32], text: 'Print' })),
    'header-centre': page({ controls: [{ ...share, y: 66 }, exporter, search, terms] }),
    'header-icon': page({ h1: { x: 16, y: 64, size: 20, text: 'Orders' } }),
    search: page({ controls: [share, exporter, { ...search, w: 200, text: 'Find a customer' }, terms] }),
    overflow: page({}, { overflowX: '420 > 375', wide: ['main > table (0→420)'] }),
    top: page({ vh: 812, content: { top: 300, at: 'main > ul', text: 'Order list' } }),
    'top-rows': page({ vh: 812, content: { top: 260, at: 'main > ul', text: 'Order list' }, chips: [chip({ y: 190, text: 'Reply until 14:05' })] }),
    note: page({ notes: [note()] }),
  }
  for (const [rule, r] of Object.entries(cases)) assert.deepEqual(rules(r), [rule], rule)
  assert.match(findings(cases.text)[0].detail, /3 texts at 10px/)
  assert.match(findings(cases['header-buttons'])[0].detail, /3 controls: Share, Export, Print/)
  assert.equal(findings(cases.edge)[0].at, 'card')
})

test('the top of a page takes 35% of the screen at most before its content: a pixel more passes, two do not', () => {
  const at = top => rules(page({ vh: 800, content: { top, at: 'main > ul', text: 'List' } }))
  assert.deepEqual(at(280), [])
  assert.deepEqual(at(281), [])
  assert.deepEqual(at(282), ['top'])
  assert.match(findings(page({ vh: 800, content: { top: 400, at: 'main > ul', text: 'List' } }))[0].detail, /starts at 400 of 800 \(50%\), want 35% or less/)
})

test('rows above the content: tabs, links, the top bar and what stands below it do not count; centres 10 apart are one row', () => {
  const content = { top: 400, at: 'main > ul', text: 'List' }
  const tab = control({ kind: 'tab', y: 100, text: 'All' })
  const bar = control({ kind: 'icon', w: 32, y: 8, tap: [32, 32], layer: 'top', text: 'Menu' })
  const below = control({ y: 500, text: 'Load more' })
  assert.deepEqual(rules(page({ vh: 1200, content, controls: [...clean.audit.controls, tab, bar, below], chips: [chip()] })), [])
  const f = findings(page({ vh: 1200, content, chips: [chip(), chip({ y: 200, x: 16, text: 'Your number' })] }))
  assert.deepEqual(f.map(x => x.rule), ['top-rows'])
  assert.match(f[0].detail, /3 rows of controls or chips above the content \(Share, Export, Waiting \/ Search orders \/ Your number\), want 2 at most/)
  assert.deepEqual(topRows([chip({ y: 10 }), chip({ y: 19 }), chip({ y: 30 })], 100).map(r => r.length), [2, 1])
})

test('a coloured note of three lines needs no close button, a higher one does', () => {
  assert.deepEqual(rules(page({ notes: [note({ lines: 3 })] })), [])
  assert.deepEqual(rules(page({ notes: [note({ close: true })] })), [])
  assert.match(findings(page({ notes: [note({ lines: 8 })] }))[0].detail, /8 lines high with no close button/)
})

test('one pixel either way passes, two do not', () => {
  assert.deepEqual(rules(plus('controls', control({ h: 31.6 }))), [])
  assert.deepEqual(rules(plus('controls', control({ h: 34 }))), ['height'])
  assert.deepEqual(rules(plus('controls', control({ kind: 'chip', h: 28, tap: [80, 31] }))), [])
  assert.deepEqual(rules(page({ blocks: [block({ x: 17, radius: 11 }), block({ top: 315, bottom: 500 })] })), [])
})

test('a closed drawer is left out', () => {
  assert.deepEqual(rules(plus('controls', control({ layer: 'drawer', h: 20, tap: [100, 20] }))), [])
  assert.deepEqual(rules(plus('rows', { y: 300, layer: 'drawer', h: [32, 20], text: ['a', 'b'], right: 0, left: 0, at: 'nav' })), [])
})

test('an exception may name the block above a gap', () => {
  const hint = block({ top: 140, bottom: 188, pad: [12, 12, 4], radius: 12, cls: 'rounded-xl bg-surface-secondary px-3 py-1', text: 'Press and hold a card to adjust it.' })
  const r = page({ blocks: [hint, block({ top: 200, bottom: 300 }), block({ top: 316, bottom: 500, text: 'Totals' })] })
  assert.deepEqual(findings(r).filter(f => f.rule === 'gap').map(f => f.above), ['Press and hold a card to adjust it.'])
  const { accepted } = parseExceptions({ accepted: [{ rule: 'gap', above: '^Press and hold a card', reason: 'the hint is not a card' }, { rule: 'pad', text: '^Press and hold a card', reason: 'a pill' }] })
  assert.deepEqual(applyExceptions(findings(r), accepted).map(f => f.rule), [])
})

test('a segmented bar is a control, not a card', () => {
  const bar = block({ top: 148, bottom: 184, right: 95, radius: 8, pad: [2, 2, 2], cls: 'inline-flex w-fit h-control max-w-full gap-0.5 p-0.5 border rounded-lg', text: 'None Previous period Last year' })
  assert.deepEqual(rules(plus('blocks', bar)), [])
  assert.deepEqual(rules(plus('blocks', { ...bar, cls: 'flex h-7 max-md:h-control border rounded-lg' })), [])
  assert.deepEqual(rules(plus('blocks', { ...bar, cls: 'inline-flex w-fit gap-0.5 p-0.5 border rounded-lg' })).sort(), ['edge', 'pad', 'radius'])
})

test('a control hidden until it has the focus is left out', () => {
  const adjust = control({ kind: 'chip', h: 14, w: 26, tap: [26, 14], text: 'Adjust the cards here', cls: 'sr-only !m-0 px-3 py-1.5 focus:not-sr-only focus:absolute' })
  assert.deepEqual(rules(plus('controls', adjust)), [])
  assert.deepEqual(rules(plus('controls', { ...adjust, cls: 'sr-only focus-visible:not-sr-only' })), [])
  assert.deepEqual(rules(plus('controls', { ...adjust, cls: 'px-3 py-1.5' })), ['tap'])
})

test('a link inside a sentence needs no tap area', () => {
  assert.deepEqual(rules(plus('controls', { ...terms, inline: true })), [])
  assert.deepEqual(rules(plus('controls', { ...terms, inline: false })), ['tap'])
})

test('a control that fails its height is not reported under tap too, unless its height is excused', () => {
  const small = control({ h: 28, w: 80, tap: [80, 28] })
  assert.deepEqual(findings(plus('controls', small)).map(f => [f.rule, f.text]), [['height', 'Save']])
  const handle = control({ kind: 'icon', w: 16, h: 16, tap: [44, 44], text: 'Move Hero' })
  const excused = [{ rule: 'height', text: '^Move ' }]
  assert.deepEqual(rules(plus('controls', handle), excused), ['height'])
  assert.deepEqual(rules(plus('controls', { ...handle, tap: [16, 16] }), excused), ['height', 'tap'])
})

test('the gap rule leaves section breaks and spaces with a heading or control in them alone', () => {
  const blocks = [block(), block({ top: 324, bottom: 500 })]
  assert.deepEqual(rules(page({ blocks, bare: [{ tag: 'h2', x: 16, right: 16, top: 302, bottom: 322, align: 'start', size: 18, text: 'Totals' }] })), [])
  assert.deepEqual(rules(page({ blocks, controls: [share, exporter, search, terms, control({ y: 301, h: 22, tap: [120, 44], kind: 'link', boxed: false })] })), [])
  assert.deepEqual(rules(page({ blocks: [block(), block({ top: 348, bottom: 500 })] })), [])
})

test('cards of one list may stand 12 apart, other blocks 16', () => {
  const card = o => block({ cls: 'rounded-xl border p-4', text: 'Order', ...o })
  assert.deepEqual(rules(page({ blocks: [card(), card({ top: 312, bottom: 400 })] })), [])
  assert.deepEqual(rules(page({ blocks: [card(), card({ top: 316, bottom: 400 })] })), [])
  assert.deepEqual(rules(page({ blocks: [block(), card({ top: 312, bottom: 400 })] })), ['gap'])
  assert.deepEqual(rules(page({ blocks: [card(), card({ top: 308, bottom: 400 })] })), ['gap'])
  assert.match(findings(page({ blocks: [card(), card({ top: 308, bottom: 400 })] }))[0].detail, /12 in a list/)
  assert.deepEqual(rules(page({ blocks: [card({ cls: 'rounded-xl border p-4 border-yellow-400 dark:border-yellow-600' }), card({ top: 312, bottom: 400 })] })), [])
  assert.deepEqual(rules(page({ blocks: [card({ cls: 'rounded-xl border-2 p-4' }), card({ top: 312, bottom: 400 })] })), ['gap'])
})

test('a segmented option of 26 passes inside a 32 frame, not inside a smaller one', () => {
  const option = o => control({ kind: 'tab', h: 26, w: 80, tap: [80, 26], text: 'Week', boxed: false, frame: 32, ...o })
  assert.deepEqual(rules(plus('controls', option(), option({ text: 'Month', kind: 'link' }))), [])
  assert.deepEqual(rules(plus('controls', option({ frame: 28 }))), ['height'])
  assert.deepEqual(rules(plus('controls', option({ h: 22, tap: [80, 22] }))), ['height'])
  assert.deepEqual(rules(plus('controls', option({ frame: undefined }))), ['height'])
})

test('a band from edge to edge is not judged as a card', () => {
  assert.deepEqual(rules(page({ blocks: [block({ x: 0, right: 0, radius: 0, nested: 1 }), clean.audit.blocks[1]] })), [])
  assert.deepEqual(rules(page({ blocks: [block({ x: 0, right: 0, radius: 0, pad: [8, 8, 0] }), clean.audit.blocks[1]] })), ['pad'])
})

test('a picture link is not an icon button', () => {
  assert.deepEqual(rules(plus('controls', control({ kind: 'icon', text: '', w: 343, h: 429, tap: [343, 429] }))), [])
  assert.deepEqual(rules(plus('controls', control({ kind: 'icon', text: 'Download', w: 32, h: 128, tap: [32, 128] }))), ['height'])
})

test('an icon cell wider than tall, in a bar of icons, is judged by its height', () => {
  assert.deepEqual(rules(plus('controls', control({ kind: 'icon', text: 'Profile', w: 52, h: 32, tap: [52, 32] }))), [])
  assert.deepEqual(rules(plus('controls', control({ kind: 'icon', text: 'Profile', w: 52, h: 50, tap: [52, 50] }))), ['height'])
  assert.deepEqual(rules(plus('controls', control({ kind: 'icon', text: 'Close', w: 48, h: 48, tap: [48, 48] }))), ['height'])
})

test('a bare icon may be 32 to 44, a drawn one is 32', () => {
  const icon = (n, boxed) => control({ kind: 'icon', text: 'Close', w: n, h: n, tap: [n, n], boxed })
  for (const n of [32, 40, 44]) assert.deepEqual(rules(plus('controls', icon(n, false))), [], n)
  for (const n of [26, 48]) assert.deepEqual(rules(plus('controls', icon(n, false))), ['height'], n)
  assert.deepEqual(rules(plus('controls', icon(44, true))), ['height'])
  assert.match(findings(plus('controls', icon(44, true)))[0].detail, /want 32×32/)
})

test('nothing is judged at desktop width', () => {
  const r = page({ vw: 1280, h1: { x: 16, y: 64, size: 20, text: 'Orders' }, controls: [control({ h: 20, tap: [10, 10] })], blocks: [block({ x: 0, radius: 3 })], small: { 9: 2 } }, { width: 1280, overflowX: '1400 > 1280' })
  assert.deepEqual(findings(r), [])
})

test('a page shot without --audit can still scroll sideways', () => {
  assert.deepEqual(rules({ path: '/a', width: 375, overflowX: '400 > 375', wide: [] }), ['overflow'])
  assert.deepEqual(rules({ path: '/a', width: 375, overflowX: null }), [])
})

test('an accepted entry needs its rule and every regex it gives to match, and a reason', () => {
  const f = (rule, path, text) => ({ rule, path, width: 375, text, at: 'div.row', detail: '16×16, want 32×32' })
  const found = [f('height', '/settings/homepage', 'Move Hero slides'), f('height', '/settings/homepage', 'Save'), f('height', '/settings/other', 'Move X'), f('tap', '/settings/homepage', 'Move Y')]
  const { accepted } = parseExceptions({ accepted: [{ rule: 'height', path: '^/settings/homepage$', text: '^Move ', detail: '^16×16', reason: 'drag handles keep a 16 px grip' }] })
  assert.deepEqual(applyExceptions(found, accepted).map(x => x.text), ['Save', 'Move X', 'Move Y'])
  assert.deepEqual(applyExceptions(found, [{ rule: 'height', path: '^/settings/', detail: '^32' }]), found)
  assert.throws(() => parseExceptions({ accepted: [{ rule: 'tap', path: '^/x$' }] }), /no reason/)
  assert.throws(() => parseExceptions('{"accepted":[{"rule":"tap","reason":"  "}]}'), /no reason/)
  assert.throws(() => parseExceptions({ accepted: [{ rule: 'taps', reason: 'x' }] }), /unknown rule/)
  assert.throws(() => parseExceptions({ accepted: [{ rule: 'tap', text: '(', reason: 'x' }] }), /not a regex/)
  assert.throws(() => parseExceptions({ limits: { height: 2.5 } }), /whole number/)
})

test('the totals leave accepted findings out, count them apart, and skip desktop pages', () => {
  const handle = control({ kind: 'icon', w: 16, h: 16, tap: [44, 44], text: 'Move Hero' })
  const home = page({ controls: [...clean.audit.controls, handle, control({ h: 36, tap: [120, 36] })] }, { path: '/settings/homepage' })
  const desk = page({ vw: 1280, controls: [control({ h: 20 })] }, { path: '/desk', width: 1280 })
  const exceptions = parseExceptions({ accepted: [{ rule: 'height', path: '^/settings/homepage$', text: '^Move ', reason: 'drag handle' }], limits: { height: 0 } })
  const r = audit([{ app: 'admin', results: [home, desk, clean] }], { exceptions })
  assert.equal(r.accepted, 1)
  assert.equal(r.totals.height, 1)
  assert.equal(r.measured, 2)
  assert.deepEqual(r.pages.map(p => p.path), ['/orders', '/settings/homepage'])
  assert.deepEqual(r.over, { height: 1 })
  assert.deepEqual(Object.keys(audit([{ results: [home] }], { rules: ['tap', 'row'] }).totals), ['tap', 'row'])
})

test('a rule fails only above its limit', () => {
  assert.equal(exitCode({ height: 5, tap: 9 }, { height: 5 }), 0)
  assert.equal(exitCode({ height: 6, tap: 9 }, { height: 5 }), 1)
  assert.equal(exitCode({ height: 6 }, {}), 0)
  assert.deepEqual(overLimits({ height: 6, tap: 2 }, { height: 5, tap: 3 }), { height: 1 })
})

test('--update only lowers a limit and starts a missing one at its total', () => {
  const next = nextLimits({ tap: 4, height: 10 }, { height: 7, tap: 9, row: 0 })
  assert.deepEqual(next, { tap: 4, height: 7, row: 0 })
  assert.deepEqual(Object.keys(next), ['tap', 'height', 'row'])
  assert.deepEqual(nextLimits({ height: 3 }, {}), { height: 3 })
})

test('compare reports a moved control and an added one, and leaves unchanged pages clean', () => {
  const at = (path, controls) => page({ vw: 1280, controls }, { path, width: 1280 })
  const save = control(), cancel = control({ text: 'Cancel', x: 150 })
  const before = { results: [at('/a', [save, cancel]), at('/b', [save]), at('/gone', [])] }
  const after = { results: [at('/a', [{ ...save, y: 720 }, cancel, control({ text: 'Delete' })]), at('/b', [{ ...save, h: 32.8 }]), at('/new', [])] }
  const { pages, totals } = compare(before, after)
  const a = pages.find(p => p.path === '/a')
  assert.equal(a.status, 'changed')
  assert.deepEqual(a.changes.map(c => [c.change, c.what, c.text]), [['moved', 'control', 'Save'], ['added', 'control', 'Delete']])
  assert.equal(a.changes[0].detail, 'y 700→720')
  assert.deepEqual(pages.map(p => [p.path, p.status]), [['/a', 'changed'], ['/b', 'clean'], ['/gone', 'before only'], ['/new', 'after only']])
  assert.deepEqual([totals.changed, totals.clean, totals.moved, totals.added, totals.removed], [1, 1, 1, 1, 0])
  const shifted = compare({ results: [at('/a', [])] }, { results: [page({ vw: 1280, controls: [], blocks: [block({ top: 230, bottom: 330 })], height: 1430 }, { path: '/a', width: 1280 })] })
  assert.deepEqual(shifted.pages[0].changes.map(c => [c.change, c.what]), [['moved', 'block'], ['removed', 'block'], ['moved', 'page']])
})

test('the shop and the business portal wear the store look: no page icon is asked of their titles', () => {
  const bare = page({ h1: { x: 16, y: 64, size: 20, text: 'All products' } })
  assert.ok(findings(bare).some(f => f.rule === 'header-icon'))
  for (const app of ['storefront', 'business']) assert.ok(!findings(bare, [], { app }).some(f => f.rule === 'header-icon'), app)
  assert.equal(audit([{ app: 'storefront', results: [bare] }]).totals['header-icon'], 0)
  assert.equal(audit([{ app: 'admin', results: [bare] }]).totals['header-icon'], 1)
})

test('the store look keeps its theme corners and its container edge; an edge under 16 or uneven is still found', () => {
  const r = page({ blocks: [block({ x: 20, right: 20, radius: 6 }), block({ top: 316, bottom: 500, x: 12, right: 12, radius: 8, text: 'Nav' }), block({ top: 516, bottom: 600, x: 16, right: 40, text: 'Side' })] })
  const shop = findings(r, [], { app: 'storefront' })
  assert.deepEqual(shop.filter(f => f.rule === 'radius'), [])
  assert.deepEqual(shop.filter(f => f.rule === 'edge').map(f => f.text), ['Nav', 'Side'])
  const admin = findings(r, [], { app: 'admin' })
  assert.equal(admin.filter(f => f.rule === 'radius').length, 2)
  assert.equal(admin.filter(f => f.rule === 'edge').length, 3)
})

test('small text says where it stands when the run took samples', () => {
  const r = page({ small: { 10: 2, 11: 4 }, smallAt: [{ size: 10, text: 'Sold out', at: 'main > div.card', y: 420 }] })
  const [f] = findings(r).filter(x => x.rule === 'text')
  assert.equal(f.at, 'main > div.card')
  assert.equal(f.y, 420)
  assert.match(f.detail, /2 texts at 10px, want 11 or more: "Sold out"/)
  assert.equal(findings(page({ small: { 10: 1 } })).find(x => x.rule === 'text').at, '')
})
