// node --test infra/scripts/check-rtl-classes.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { areaOf, compare, countIn, parseList, parseReasons, physicalClasses } from './check-rtl-classes.mjs'

test('finds the classes that name a side', () => {
  assert.deepEqual(physicalClasses(`className="ml-2 md:pr-4 -left-1 text-right rounded-tl-lg border-l hover:translate-x-1 space-x-4"`), [
    'ml-2', 'md:pr-4', '-left-1', 'text-right', 'rounded-tl-lg', 'border-l', 'hover:translate-x-1', 'space-x-4',
  ])
  assert.deepEqual(physicalClasses('className={`!ml-[3px] ${open ? "right-0" : "left-full"}`}'), ['ml-[3px]', 'right-0', 'left-full'])
})

test('leaves out what follows the text, sits in the middle or mirrors itself', () => {
  for (const line of [
    `className="ms-2 pe-4 start-0 text-end rounded-s-lg border-e gap-x-4"`,
    `className="left-1/2 -translate-x-1/2"`,
    `className="absolute left-0 right-0 pl-4 pr-4"`,
    `className="start-0 -translate-x-4 rtl:translate-x-4"`,
    `className="space-x-4 rtl:space-x-reverse"`,
    `className="origin-left rtl:origin-right"`,
    `  // the old class was ml-2`,
    `const left = a.left - 1`,
  ])
    assert.deepEqual(physicalClasses(line), [], line)
})

test('a pair with two sizes, or on two breakpoints, is not a mirror', () => {
  assert.deepEqual(physicalClasses(`className="pl-10 pr-3"`), ['pl-10', 'pr-3'])
  assert.deepEqual(physicalClasses(`className="left-0 md:right-0"`), ['left-0', 'md:right-0'])
})

test('sorts files into areas and leaves tests out', () => {
  assert.equal(areaOf('infra/shared/store-core/src/components/visitor/slides/Slides.tsx'), 'visitor')
  assert.equal(areaOf('infra/shared/store-core/src/components/ui/Select.tsx'), 'shared')
  assert.equal(areaOf('admin-service/src/app/page.tsx'), 'admin')
  assert.equal(areaOf('admin-service/integration-tests/ui/a.test.tsx'), null)
  assert.equal(areaOf('mobile-service/client/app/index.tsx'), null)
})

test('a file may lose classes but not gain any', () => {
  const listed = parseList('a.tsx 2\nb.tsx 1\n')
  assert.equal(countIn('<i className="ml-1" />\n<i className="mr-1" />\n'), 2)
  assert.deepEqual(compare(new Map([['a.tsx', 3]]), listed), { over: [{ file: 'a.tsx', n: 3, allowed: 2 }], stale: [{ file: 'b.tsx', n: 0, allowed: 1 }] })
  assert.deepEqual(compare(new Map([['a.tsx', 2], ['b.tsx', 1]]), listed), { over: [], stale: [] })
})

test('a line may say why its classes stay', () => {
  const text = 'a.tsx 2 # a layer placed in % over a picture\nb.tsx 1\n'
  assert.deepEqual([...parseList(text)], [['a.tsx', 2], ['b.tsx', 1]])
  assert.deepEqual([...parseReasons(text)], [['a.tsx', '# a layer placed in % over a picture']])
})
