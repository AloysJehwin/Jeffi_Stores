import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import glob from 'fast-glob'

// Every address the admin links to is a page it has. In a link ${…} stands for any text; in a page's path [x] does.
const SOURCES = ['admin-service/src/**/*.{ts,tsx}', 'infra/shared/store-core/src/components/admin/**/*.tsx', 'infra/shared/store-core/src/lib/admin/**/*.ts']
const PAGES = glob
  .sync('admin-service/src/app/\\(admin\\)/admin/**/page.tsx')
  .map(f => path.dirname(f).split('/').slice(5).filter(s => !s.startsWith('(')))

const same = (page: string, link: string) =>
  page.startsWith('[') || new RegExp(`^${link.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(page)
const exists = (link: string) => {
  const segs = link.split('/').filter(Boolean)
  if (segs[0] === 'admin') segs.shift()
  return PAGES.some(p => p.length === segs.length && p.every((s, i) => same(s, segs[i])))
}
/** Where the `{` before `from` closes. */
const closing = (src: string, from: number) => {
  let i = from
  for (let depth = 1; depth && i < src.length; i++) depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0
  return i
}
/** The strings that start with one slash, each ${…} as * (what stands inside it is no link of its own). */
const literals = (code: string) => {
  const out: string[] = []
  const open = /["'`](?=\/(?!\/))/g
  for (let m: RegExpExecArray | null; (m = open.exec(code)); ) {
    let link = ''
    let i = open.lastIndex
    for (; i < code.length && code[i] !== m[0] && code[i] !== '\n'; i++) {
      const hole = m[0] === '`' && code.startsWith('${', i)
      link += hole ? '*' : code[i]
      if (hole) i = closing(code, i + 2) - 1
    }
    open.lastIndex = i + 1
    out.push(link)
  }
  return out
}
/** The link without its query: a ${…} after text may be one too (`/orders${qs}`). */
const forms = (raw: string) => {
  const link = raw.split(/[?#]/)[0]
  return [link, link.replace(/([^/])\*$/, '$1')]
}
/** What stands in href="…" and href={…}. */
const hrefs = (src: string) =>
  [...src.matchAll(/\bhref=(["{])/g)].flatMap(m => {
    const start = m.index! + m[0].length
    return literals(m[1] === '"' ? src.slice(start - 1, src.indexOf('"', start) + 1) : src.slice(start, closing(src, start) - 1))
  })

describe('admin links', () => {
  it('lead to admin pages that exist', () => {
    // Under app/api and in draft-discard the same strings are the document service's addresses.
    const files = glob.sync(SOURCES).filter(f => !/\.test\.|\/app\/api\/|draft-discard\.ts$/.test(f))
    expect(files.length).toBeGreaterThan(500)
    const dead = new Set<string>()
    let links = 0
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8')
      for (const raw of [...literals(src).filter(l => /^\/admin\//.test(l)), ...hrefs(src)]) {
        if (raw.startsWith('/api/')) continue
        links++
        if (!forms(raw).some(exists)) dead.add(`${path.basename(f)}: ${raw}`)
      }
    }
    expect(links).toBeGreaterThan(500)
    expect([...dead]).toEqual([])
  })
})
