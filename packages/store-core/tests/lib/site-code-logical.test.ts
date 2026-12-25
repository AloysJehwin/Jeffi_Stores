import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { logicalClass, logicalClasses, logicalCss, logicalDecl } from '@/lib/site/code/logical'
import { currentCss } from '@/lib/site/code/css'
import { readClasses, setPanelValue, utilityProp } from '@/lib/site/code/classes'

// Every class the translator knows, and what it becomes.
const KNOWN: [string, string][] = [
  ['ml-4', 'ms-4'], ['-ml-2', '-ms-2'], ['ml-auto', 'ms-auto'], ['ml-px', 'ms-px'], ['ml-[3px]', 'ms-[3px]'],
  ['mr-4', 'me-4'], ['-mr-2', '-me-2'], ['mr-auto', 'me-auto'],
  ['pl-4', 'ps-4'], ['pl-0.5', 'ps-0.5'], ['pr-4', 'pe-4'], ['pr-[2cqw]', 'pe-[2cqw]'],
  ['scroll-ml-4', 'scroll-ms-4'], ['scroll-mr-4', 'scroll-me-4'], ['scroll-pl-4', 'scroll-ps-4'], ['scroll-pr-4', 'scroll-pe-4'],
  ['left-0', 'start-0'], ['-left-24', '-start-24'], ['left-1/3', 'start-1/3'], ['left-full', 'start-full'], ['left-[12px]', 'start-[12px]'],
  ['right-0', 'end-0'], ['-right-20', '-end-20'], ['right-auto', 'end-auto'],
  ['rounded-l', 'rounded-s'], ['rounded-l-lg', 'rounded-s-lg'], ['rounded-r-2xl', 'rounded-e-2xl'],
  ['rounded-tl-lg', 'rounded-ss-lg'], ['rounded-tr', 'rounded-se'], ['rounded-bl-xl', 'rounded-es-xl'], ['rounded-br-none', 'rounded-ee-none'],
  ['border-l', 'border-s'], ['border-l-4', 'border-s-4'], ['border-r-2', 'border-e-2'], ['border-l-primary-600', 'border-s-primary-600'], ['border-r-[3px]', 'border-e-[3px]'],
  ['text-left', 'text-start'], ['text-right', 'text-end'],
  ['float-left', 'float-start'], ['float-right', 'float-end'], ['clear-left', 'clear-start'], ['clear-right', 'clear-end'],
  ['md:ml-4', 'md:ms-4'], ['md:hover:-mr-1', 'md:hover:-me-1'], ['!pl-2', '!ps-2'], ['sm:!text-left', 'sm:!text-start'], ['group-hover:left-2', 'group-hover:start-2'],
]
// Kept as they are: centring pairs, free layers in % over a picture, and what has no logical twin.
const KEPT = [
  'left-1/2', '-left-1/2', 'right-1/2', 'left-[50%]', 'md:left-[8%]', 'lg:right-[12.5%]', 'md:left-[calc(50%-2rem)]',
  'translate-x-2', '-translate-x-1/2', 'origin-left', 'origin-top-right', 'ms-4', 'text-center', 'px-4', 'mx-auto', 'inset-x-0',
  'border', 'border-2', 'border-primary-600', 'rounded-lg', 'rounded-t-lg', 'leftover', 'text-lg', 'space-x-reverse',
]

describe('logical classes', () => {
  it.each(KNOWN)('%s → %s', (from, to) => {
    expect(logicalClass(from)).toBe(to)
  })

  it.each(KEPT)('%s stays', c => {
    expect(logicalClass(c)).toBe(c)
  })

  it('turns a class string round and gives a spaced row its rtl: reverse', () => {
    expect(logicalClasses('flex ml-4 md:text-left left-1/2 -translate-x-1/2')).toBe('flex ms-4 md:text-start left-1/2 -translate-x-1/2')
    expect(logicalClasses('flex space-x-4')).toBe('flex space-x-4 rtl:space-x-reverse')
    expect(logicalClasses('md:divide-x-2 divide-y')).toBe('md:divide-x-2 divide-y rtl:divide-x-reverse')
    expect(logicalClasses('flex flex-row-reverse space-x-4 space-x-reverse')).toBe('flex flex-row-reverse space-x-4 space-x-reverse')
    expect(logicalClasses('space-y-4')).toBe('space-y-4')
  })
})

describe('logical declarations', () => {
  const PROPS: [string, string][] = [
    ['margin-left', 'margin-inline-start'], ['margin-right', 'margin-inline-end'], ['padding-left', 'padding-inline-start'], ['padding-right', 'padding-inline-end'],
    ['scroll-margin-left', 'scroll-margin-inline-start'], ['scroll-margin-right', 'scroll-margin-inline-end'], ['scroll-padding-left', 'scroll-padding-inline-start'], ['scroll-padding-right', 'scroll-padding-inline-end'],
    ['left', 'inset-inline-start'], ['right', 'inset-inline-end'],
    ['border-left', 'border-inline-start'], ['border-right', 'border-inline-end'], ['border-left-width', 'border-inline-start-width'], ['border-right-width', 'border-inline-end-width'],
    ['border-left-color', 'border-inline-start-color'], ['border-right-color', 'border-inline-end-color'], ['border-left-style', 'border-inline-start-style'], ['border-right-style', 'border-inline-end-style'],
    ['border-top-left-radius', 'border-start-start-radius'], ['border-top-right-radius', 'border-start-end-radius'], ['border-bottom-left-radius', 'border-end-start-radius'], ['border-bottom-right-radius', 'border-end-end-radius'],
  ]
  it.each(PROPS)('%s → %s', (from, to) => {
    expect(logicalDecl(from, '1rem')).toEqual([to, '1rem'])
  })

  it('turns the values of alignment and floats', () => {
    expect(logicalDecl('text-align', 'left')).toEqual(['text-align', 'start'])
    expect(logicalDecl('text-align', 'right')).toEqual(['text-align', 'end'])
    expect(logicalDecl('float', 'left')).toEqual(['float', 'inline-start'])
    expect(logicalDecl('clear', 'right')).toEqual(['clear', 'inline-end'])
    expect(logicalDecl('text-align', 'center')).toBeNull()
    expect(logicalDecl('margin-top', '1rem')).toBeNull()
  })
})

describe('a stored section drawn', () => {
  const S = '[data-code-section="cs-1"]'
  it('makes the rules of its physical classes logical and leaves the rest as saved', () => {
    const css = [
      `${S} .ml-4.cs-1{margin-left:1rem}`,
      `@media (min-width:768px){${S} .md\\:text-left.cs-1{text-align:left}}`,
      `${S} .-left-24.cs-1{left:-6rem}`,
      `${S} .left-1\\/2.cs-1{left:50%}`,
      `${S} .md\\:left-\\[8\\%\\].cs-1{left:8%}`,
      `${S} .space-x-4.cs-1>:not([hidden])~:not([hidden]){--tw-space-x-reverse:0;margin-right:calc(1rem * var(--tw-space-x-reverse));margin-left:calc(1rem * calc(1 - var(--tw-space-x-reverse)))}`,
      `${S} .rounded-l-lg.cs-1{border-top-left-radius:0.5rem;border-bottom-left-radius:0.5rem}`,
      `${S} .border-r-2.cs-1{border-right-width:2px}`,
      `@keyframes marquee{from{left:0}to{left:-100%}}`,
    ].join('')
    const out = logicalCss(css)
    expect(out).toContain('.ml-4.cs-1{margin-inline-start:1rem}')
    expect(out).toContain('{text-align:start}')
    expect(out).toContain('.-left-24.cs-1{inset-inline-start:-6rem}')
    expect(out).toContain('.left-1\\/2.cs-1{left:50%}')
    expect(out).toContain('{left:8%}')
    expect(out).toContain('margin-inline-end:calc(1rem * var(--tw-space-x-reverse));margin-inline-start:calc(1rem * calc(1 - var(--tw-space-x-reverse)))')
    expect(out).toContain('{border-start-start-radius:0.5rem;border-end-start-radius:0.5rem}')
    expect(out).toContain('{border-inline-end-width:2px}')
    expect(out).toContain('from{left:0}to{left:-100%}')
  })

  it('reaches every stored section through currentCss, and leaves CSS without sides untouched', () => {
    const css = `/*cs:3*/${S} .pl-4.cs-1{padding-left:1rem}`
    expect(currentCss(css, 'cs-1')).toBe(`/*cs:3*/${S} .pl-4.cs-1{padding-inline-start:1rem}`)
    const plain = `/*cs:3*/${S} .text-4xl.cs-1{font-size:2.25rem}`
    expect(currentCss(plain, 'cs-1')).toBe(plain)
  })
})

describe('the style panel', () => {
  it('reads old physical sides and writes logical ones', () => {
    expect(utilityProp('pl-4')).toEqual({ prop: 'paddingLeft', value: '4' })
    expect(utilityProp('ps-4')).toEqual({ prop: 'paddingLeft', value: '4' })
    expect(utilityProp('-me-2')).toEqual({ prop: 'marginRight', value: '-2' })
    expect(utilityProp('text-start')).toEqual({ prop: 'textAlign', value: 'left' })
    expect(utilityProp('text-right')).toEqual({ prop: 'textAlign', value: 'right' })
    expect(setPanelValue('flex lg:pl-4', 'lg', 'paddingLeft', '6')).toBe('flex lg:ps-6')
    expect(setPanelValue('lg:ml-2', 'lg', 'marginLeft', '-1')).toBe('lg:-ms-1')
    expect(setPanelValue('lg:text-left', 'lg', 'textAlign', 'right')).toBe('lg:text-end')
    expect(readClasses('text-end').values.base.textAlign).toBe('right')
  })
})

describe('the theme templates', () => {
  it('write no left/right class that has a logical twin', () => {
    const dir = path.resolve(__dirname, '../../src/lib/site/themes/templates')
    const left: string[] = []
    const walk = (o: unknown): void => {
      if (Array.isArray(o)) o.forEach(walk)
      else if (o && typeof o === 'object')
        for (const [k, v] of Object.entries(o)) {
          if (k === 'source' && typeof v === 'string') left.push(...v.split(/[\s"'`{}]+/).filter(t => t && logicalClass(t) !== t))
          else walk(v)
        }
    }
    for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.json'))) walk(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    expect(left).toEqual([])
  })
})
