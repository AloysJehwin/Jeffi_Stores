import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import glob from 'fast-glob'

// Every admin address the dashboard and Home link to is a page that exists (a dynamic part matches any [segment]).
const SOURCES = [
  'admin-service/src/app/\\(admin\\)/admin/dashboard/**/*.tsx',
  'admin-service/src/app/\\(admin\\)/admin/home/**/*.{ts,tsx}',
  'admin-service/src/app/\\(admin\\)/admin/page.tsx',
  'packages/store-core/src/components/admin/home/**/*.tsx',
  'packages/store-core/src/components/admin/dashboard/**/*.tsx',
  'packages/store-core/src/lib/admin/home/**/*.ts',
]
const ROOT = 'admin-service/src/app/(admin)/admin'

function pageExists(dir: string, segs: string[]): boolean {
  if (!segs.length) return fs.existsSync(path.join(dir, 'page.tsx'))
  const [seg, ...rest] = segs
  const dirs = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
  return dirs.some(d =>
    d.startsWith('(') ? pageExists(path.join(dir, d), segs) : (d === seg || (d.startsWith('[') && seg.startsWith('${'))) && pageExists(path.join(dir, d), rest)
  )
}

describe('dashboard and Home links', () => {
  it('lead to admin pages that exist', () => {
    const files = glob.sync(SOURCES, { cwd: process.cwd() }).filter(f => !f.includes('.test.'))
    expect(files.length).toBeGreaterThan(20)
    const dead: string[] = []
    let links = 0
    for (const f of files) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/['"`]\/admin(\/[\w\-/]*(?:\$\{[^}]+\}[\w\-/]*)*)/g)) {
        links++
        // A ${…} inside a part adds a query (?c=…); one that is the whole part is an id.
        const segs = m[1].split('/').filter(Boolean).map(s => (s.indexOf('${') > 0 ? s.slice(0, s.indexOf('${')) : s))
        if (!pageExists(ROOT, segs)) dead.push(`${path.basename(f)}: /admin${m[1]}`)
      }
    }
    expect(links).toBeGreaterThan(50)
    expect(dead).toEqual([])
  })
})
