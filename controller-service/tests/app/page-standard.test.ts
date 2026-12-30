import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// The admin page standard on the controller's pages (infra/docs/plans/ADMIN_LAYOUT_STANDARD.md): every page loads with a
// shape of its own, not the bare root one, and a record's status stands below the header's actions (DetailHeader
// `states`), never by its title. The period choice in the tab row has its own test in store-core.
const SRC = path.resolve(__dirname, '../../src')
const PAGES = path.join(SRC, 'app/(controller)/controller')
// They render without waiting for data, so the root shape never shows for long.
const NO_SHAPE = new Set(['/cli/approve', '/no-access'])
const STATUS_BADGES = /<(StatusBadge|StateBadge|TenantStatus|StatusChip)\b/

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

const routeOf = (dir: string) => '/' + path.relative(PAGES, dir).split(path.sep).join('/')
const redirectOnly = (src: string) => /\bredirect\(/.test(src) && !/<[A-Z]/.test(src.replace(/^import[^\n]*\n/gm, ''))

function nearestLoading(dir: string): string | null {
  for (let d = dir; d.startsWith(PAGES); d = path.dirname(d)) if (fs.existsSync(path.join(d, 'loading.tsx'))) return d
  return null
}

/** The JSX expression of each `name={...}` attribute in a file, braces balanced. */
function attributes(src: string, name: string): string[] {
  const out: string[] = []
  const re = new RegExp(`\\b${name}=\\{`, 'g')
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1
    let i = m.index + m[0].length
    for (; i < src.length && depth > 0; i++) depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0
    out.push(src.slice(m.index + m[0].length, i - 1))
  }
  return out
}

/** The opening tag of each header element in a file (up to its closing `>`, braces balanced). */
function headers(src: string): string[] {
  const out: string[] = []
  const re = /<(DetailHeader|PageHeader)\b/g
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < src.length; i++) {
      if (src[i] === '{') depth++
      else if (src[i] === '}') depth--
      else if (src[i] === '>' && depth === 0) break
    }
    out.push(src.slice(m.index, i + 1))
  }
  return out
}

describe('controller page standard', () => {
  it('gives every page a loading shape of its own', () => {
    const bare = walk(PAGES)
      .filter(f => path.basename(f) === 'page.tsx')
      .filter(f => !redirectOnly(fs.readFileSync(f, 'utf8')))
      .map(f => path.dirname(f))
      .filter(dir => !NO_SHAPE.has(routeOf(dir)) && nearestLoading(dir) === PAGES)
      .map(routeOf)
    expect(bare).toEqual([])
  })

  it('keeps a record status out of the title row', () => {
    const files = [...walk(path.join(SRC, 'app/(controller)')), ...walk(path.join(SRC, 'components'))].filter(f => f.endsWith('.tsx'))
    const beside = files.filter(f => {
      // A list's cards and rows may show it; a page header keeps it below its actions.
      return headers(fs.readFileSync(f, 'utf8')).some(h => [...attributes(h, 'status'), ...attributes(h, 'badges')].some(a => STATUS_BADGES.test(a)))
    })
    expect(beside.map(f => path.relative(SRC, f))).toEqual([])
  })

  it('reads header attributes with nested braces', () => {
    const src = '<Card badges={<TenantStatus />} /><DetailHeader status={<>{a && <StateBadge state={s} />}</>} x={1} /><p>'
    expect(headers(src)).toEqual(['<DetailHeader status={<>{a && <StateBadge state={s} />}</>} x={1} />'])
    expect(attributes(headers(src)[0], 'status')).toEqual(['<>{a && <StateBadge state={s} />}</>'])
  })
})
