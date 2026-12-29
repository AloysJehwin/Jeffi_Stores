// node --test infra/scripts/phone-controls.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { counts, decideWords, looseAreas, readList, readTag, run } from './phone-controls.mjs'

// One class string as the script reads it: each word with its place.
const ws = text => [...text.matchAll(/\S+/g)].map(m => ({ word: m[0], start: m.index, end: m.index + m[0].length, part: 0, glued: false }))
const fix = (text, tag = 'button') => {
  const d = decideWords(ws(text), tag)
  const out = [...(d?.edits ?? [])].sort((a, b) => b.start - a.start).reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), text)
  return { action: d?.action ?? null, text: out, why: d?.why ?? '' }
}

test('32 px is the control size from md up, so h-8, w-8 and size-8 become the shared one', () => {
  assert.deepEqual(fix('inline-flex h-8 items-center px-3'), { action: 'height', text: 'inline-flex h-control items-center px-3', why: '' })
  assert.equal(fix('h-8 w-8 rounded-lg').text, 'h-control w-control rounded-lg')
  assert.equal(fix('size-8 rounded-lg').text, 'size-control rounded-lg')
})

test('another height keeps its size and gets the phone one beside it', () => {
  assert.equal(fix('inline-flex h-9 items-center px-3').text, 'inline-flex h-9 max-md:h-control items-center px-3')
  assert.deepEqual(fix('h-9 w-9 rounded-lg'), { action: 'square', text: 'h-9 max-md:h-control w-9 max-md:w-control rounded-lg', why: '' })
  assert.equal(fix('size-7 rounded-full').text, 'size-7 max-md:size-control rounded-full')
  assert.deepEqual(fix('w-full rounded-lg border px-3 h-10', 'input'), { action: 'field', text: 'w-full rounded-lg border px-3 h-10 max-md:h-control', why: '' })
})

test('a padded button or a link laid out as a box gets the shared height and its text centred', () => {
  assert.deepEqual(fix('inline-flex items-center gap-2 rounded-lg px-3 py-2'), { action: 'padding', text: 'inline-flex items-center gap-2 rounded-lg px-3 py-2 max-md:min-h-control', why: '' })
  assert.equal(fix('flex gap-2 px-3 py-2', 'a').text, 'flex max-md:items-center gap-2 px-3 py-2 max-md:min-h-control')
  assert.equal(fix('w-full rounded-lg border px-3 py-2', 'input').text, 'w-full rounded-lg border px-3 py-2 max-md:h-control')
})

test('a button of one line or a field that its padding makes tall gets the phone height; menu rows and tiles keep theirs', () => {
  assert.deepEqual(fix('w-full bg-accent-500 text-sm font-semibold py-3 rounded-lg'), { action: 'padding', text: 'w-full bg-accent-500 text-sm font-semibold py-3 max-md:min-h-control rounded-lg', why: '' })
  assert.equal(fix('inline-flex items-center px-7 py-3.5 bg-accent-500 font-black', 'Link').text, 'inline-flex items-center px-7 py-3.5 max-md:min-h-control bg-accent-500 font-black')
  assert.equal(fix('ui-input w-full px-4 py-3 border', 'input').text, 'ui-input w-full px-4 py-3 max-md:h-control border')
  assert.equal(fix('flex min-h-10 items-center justify-center rounded-lg bg-accent-500 font-semibold', 'a').text, 'flex min-h-10 max-md:min-h-control items-center justify-center rounded-lg bg-accent-500 font-semibold')
  for (const [row, tag] of [['ui-btn flex items-center gap-3 px-4 py-3 rounded-lg bg-accent-50', 'Link'], ['flex flex-col items-center py-3 border font-medium', 'button'], ['rounded-xl border px-4 py-3 text-start font-medium', 'button']]) assert.equal(fix(row, tag).action, null, row)
})

test('an earlier phone size under 44 moves to the shared one', () => {
  assert.deepEqual(fix('h-9 max-md:h-9'), { action: 'phone', text: 'h-9 max-md:h-control', why: '' })
  assert.equal(fix('size-7 max-md:size-8').text, 'size-7 max-md:size-control')
})

test('a phone size for under 640 only moves to md, with the flex and centring it needs', () => {
  assert.deepEqual(fix('px-3 py-1.5 text-xs max-sm:min-h-10'), { action: 'phone', text: 'px-3 py-1.5 text-xs max-md:min-h-control', why: '' })
  assert.equal(fix('hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center', 'a').text, 'hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center')
  assert.equal(fix('h-9 max-sm:h-12').text, 'h-9 max-md:h-12')
  assert.equal(fix('rounded-full px-3 max-sm:px-2 max-sm:h-10').text, 'rounded-full px-3 max-sm:px-2 max-md:h-control')
  assert.match(fix('max-sm:h-6').why, /under 640 \(24 px\)/)
})

test('a phone size of 44 that sm: gives back keeps it to md', () => {
  assert.equal(fix('w-full min-h-11 sm:min-h-0 text-sm').text, 'w-full min-h-11 md:min-h-0 text-sm')
  assert.equal(fix('ui-btn w-11 h-11 sm:w-7 sm:h-7 rounded-full').text, 'ui-btn w-control h-control md:w-7 md:h-7 rounded-full')
  assert.equal(fix('p-1.5 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0').text, 'p-1.5 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0')
  assert.equal(fix('flex w-full items-center rounded-lg px-2.5 h-12 sm:h-10').text, 'flex w-full items-center rounded-lg px-2.5 h-12 md:h-10')
  assert.match(fix('ui-btn h-11 w-11 sm:h-auto sm:w-auto sm:px-3').why, /auto/)
  assert.equal(fix('min-h-11 py-2 sm:h-11 sm:py-0').action, null)
  assert.equal(fix('hidden sm:flex min-h-11 sm:min-h-0').action, null)
  assert.equal(fix('ui-btn h-11 w-11 sm:h-auto sm:w-auto max-md:min-h-control').text, 'ui-btn h-control w-control sm:h-auto sm:w-auto max-md:min-h-control')
})

test('a 44 of its own: a drawn control takes the shared size, a target without a box keeps it', () => {
  assert.deepEqual(fix('inline-flex h-11 items-center rounded-lg border px-4'), { action: 'own', text: 'inline-flex h-11 max-md:h-control items-center rounded-lg border px-4', why: '' })
  assert.equal(fix('rounded-lg bg-accent-600 px-4 min-h-[44px]').text, 'rounded-lg bg-accent-600 px-4 min-h-[44px] max-md:min-h-control')
  assert.equal(fix('rounded-lg border px-4 h-9 max-md:h-11').text, 'rounded-lg border px-4 h-9 max-md:h-control')
  assert.equal(fix('rounded-lg border px-4 h-control max-sm:h-11').text, 'rounded-lg border px-4 h-control')
  assert.equal(fix('ui-btn min-h-11 md:min-h-0 px-3 py-1.5').text, 'ui-btn min-h-control md:min-h-0 px-3 py-1.5')
  assert.equal(fix('ui-input h-11 px-3', 'input').text, 'ui-input h-11 max-md:h-control px-3')
  for (const text of ['flex min-h-11 items-center gap-2', 'inline-flex h-11 w-11 items-center justify-center', 'min-h-[44px] text-sm underline']) assert.equal(fix(text).action, null, text)
  assert.equal(decideWords(ws('h-11'), 'FormButton', true).action, 'own')
})

test('a control handed over in an attribute, the shop\'s link, a kit button and a style built from another one are read too', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-controls-'))
  try {
    fs.writeFileSync(path.join(dir, 'Page.tsx'), [
      "const inner = 'inline-flex h-11 items-center rounded-lg border px-3'",
      'const primary = `${inner} text-white`',
      'export default function Page() {',
      '  return (',
      '    <Header actions={<button className="h-11 rounded-lg border px-4">Save</button>}>',
      '      <LocaleLink className="inline-flex min-h-11 items-center rounded-lg border px-4" href="/a">A</LocaleLink>',
      '      <FormButton className="max-md:h-11">Kit</FormButton>',
      '      <button className={primary}>Go</button>',
      '      <button className="min-h-11 text-sm underline">Text</button>',
      '    </Header>',
      '  )',
      '}',
      '',
    ].join('\n'))
    const { found, out } = run([dir])
    assert.deepEqual([...found.values()].flat().map(f => [f.action, f.tag]).sort(), [['own', 'FormButton'], ['own', 'LocaleLink'], ['own', 'button'], ['own', 'inner']])
    const text = [...out.values()][0]
    assert.equal(text.match(/h-11/g).length, 4)
    assert.equal(text.match(/max-md:(min-)?h-control/g).length, 4)
    assert.match(text, /<button className="min-h-11 text-sm underline">/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('done, hidden on phones, or not a control size: nothing to do', () => {
  for (const text of ['h-control px-3', 'control-md', 'field-sm w-full', 'h-9 max-md:h-control', 'h-11 px-4', 'min-h-[44px] px-3', 'h-12 px-4', 'h-3 w-3 rounded-full', 'hidden h-9', 'h-9 max-md:hidden', 'h-9 max-sm:hidden', 'px-3'])
    assert.equal(fix(text).action, null, text)
})

test('what is a mark, not a box, is listed for a person until it has its tap area', () => {
  assert.equal(fix('h-5 w-5 rounded').action, 'list')
  assert.match(fix('h-5 w-5 rounded').why, /small square \(20 px\)/)
  assert.equal(fix('h-5 w-5 rounded max-md:relative max-md:hit-44').action, null)
  assert.match(fix('absolute end-2 top-2 h-8 w-8').why, /positioned/)
  assert.equal(fix('absolute end-2 top-2 h-8 w-8 max-md:hit-44').action, null)
  assert.match(fix('rounded-full px-2 text-xs h-6').why, /^chip/)
  assert.equal(fix('rounded-full px-2 text-xs h-6 max-md:relative max-md:hit-44').action, null)
  assert.match(fix('px-1 py-1 text-sm underline', 'Link').why, /text link/)
  assert.match(fix('rounded-lg bg-accent-500 px-3 py-2 text-white', 'a').why, /without flex/)
  assert.match(fix('w-full bg-transparent px-1 py-1', 'input').why, /without a box/)
  // A legend chip: 32 high with its tap area.
  assert.equal(fix('rounded-full px-2 text-xs max-md:relative max-md:min-h-8 max-md:hit-44').action, null)
  assert.match(fix('h-6 max-md:h-6').why, /small phone size \(24 px\)/)
})

test('what the script cannot change safely is listed', () => {
  assert.match(fix('h-9 sm:h-8').why, /from sm up/)
  assert.match(fix('h-9 !min-h-0 px-3').why, /important/)
  assert.match(decideWords([{ word: 'h-9', start: 0, end: 3, part: 0, glued: true }], 'button').why, /glued/)
})

test('readTag reads a tag, its attributes and the strings inside an expression', () => {
  const src = '<button type="button" className={`inline-flex ${on ? "h-9" : "h-8"}`} disabled>Go</button>'
  const tag = readTag(src, 0)
  assert.equal(tag.name, 'button')
  assert.equal(tag.self, false)
  assert.equal(src.slice(tag.end, tag.end + 2), 'Go')
  assert.deepEqual(tag.attrs.map(a => a.name), ['type', 'className', 'disabled'])
  assert.equal(tag.attrs[0].literal, 'button')
  assert.deepEqual(tag.attrs[1].parts.map(p => src.slice(p.start, p.end).trim()).filter(Boolean), ['inline-flex', 'h-9', 'h-8'])
  const input = readTag('<input className="h-9" {...rest} />', 0)
  assert.equal(input.self, true)
  assert.deepEqual(input.attrs.map(a => a.name), ['className', '...'])
  assert.equal(readTag('a < b', 2), null)
})

test('a tap area without a position of its own is refused', () => {
  const src = ['<button className="hit-44 p-1" />', '<button className="relative hit-44 p-1" />', "const X = 'absolute end-2 max-md:hit-44'", "const Y = 'p-1 max-md:hit-44'", '// hit-44 in a comment', ' * hit-44']
  assert.deepEqual(looseAreas(src.join('\n')), [1, 4])
})

test('the ratchet counts what each file still has and reads its list', () => {
  const found = new Map([['b.tsx', [{}, {}]], ['a.tsx', [{}]], ['c.tsx', []]])
  assert.deepEqual([...counts(found)], [['a.tsx', 1], ['b.tsx', 2]])
  assert.deepEqual([...readList('{"a.tsx": 2}')], [['a.tsx', 2]])
  assert.equal(readList(null), null)
})
