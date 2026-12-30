import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

// Lists, dates and times are picked in our own controls, never in the browser's: AdminSelect and TimeSelect in the
// admin and the controller, ui/Select in the shop and the owner portal, ui/DatePicker and ui/SuggestInput in both.
// Questions are asked with useConfirm and usePrompt.

const ROOT = join(__dirname, '..', '..', '..', '..', '..')
const NATIVE = /<(?:select|datalist)(?=[\s/>])|\btype=\{?\s*['"`](?:date|time|datetime-local|month|week)['"`]|\bwindow\.(?:confirm|prompt|alert)\(/g

const dirs = [...readdirSync(ROOT).filter(d => d.endsWith('-service')), ...readdirSync(join(ROOT, 'infra/shared')).map(d => join('infra/shared', d))]
  .map(d => join(ROOT, d, 'src'))
  .filter(existsSync)

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []))

// Not the "/*" of accept="image/*".
const uncommented = (code: string) => code.replace(/(^|[\s{(,;])\/\*[\s\S]*?\*\//g, '$1').replace(/(^|\s)\/\/[^\n]*/g, '$1')
const found = (code: string) => uncommented(code).match(NATIVE) ?? []

describe('controls of the browser', () => {
  it('are found however they are written, and not in a comment', () => {
    expect(found('<input accept="image/*" />\n<select\n  value={v}>\n{/* the end */}')).toHaveLength(1)
    expect(found(`<input type="date" /><TextInput type={'time'} /><datalist id="x" />`)).toHaveLength(3)
    expect(found("if (!window.confirm(t('sure'))) return")).toHaveLength(1)
    expect(found("// a native <select>\n/* <datalist> */ <Select type=\"text\" /><SelectOptions />")).toEqual([])
  })

  it('stand nowhere in the apps', () => {
    const files = dirs.flatMap(walk)
    expect(files.length).toBeGreaterThan(1000)
    expect(files.flatMap(f => found(readFileSync(f, 'utf8')).map(m => `${relative(ROOT, f)}: ${m}`))).toEqual([])
  }, 30_000)
})
