import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

// Each app may import store-core (@/) and its own code, never another app's. Store pods ship without
// the controller, so store-core and the storefront/admin/business apps must not reach @controller/*.
// Tests are held to the same rule: a test that needs another app's code belongs in that app.
// ESLint enforces this on src; this also covers tests and integration-tests, which next lint skips.

const ROOT = join(__dirname, '..', '..', '..', '..', '..')
const APPS = ['controller', 'storefront', 'admin', 'business', 'showcase'] as const
const SPEC_RE = /(['"`])@(controller|storefront|admin|business|showcase)\/[^'"`]*\1/g

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap(name => {
    const full = join(dir, name)
    if (name === 'node_modules' || name === '.next') return []
    try {
      return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx|js|mjs)$/.test(name) ? [full] : []
    } catch {
      return [] // a build/test artifact removed mid-walk under a loaded shard; skip it
    }
  })
}

const trees: { owner: (typeof APPS)[number] | 'store-core'; dirs: string[] }[] = [
  { owner: 'store-core', dirs: ['infra/shared/store-core/src', 'infra/shared/store-core/tests', 'infra/shared/store-core/integration-tests'] },
  ...APPS.map(a => ({ owner: a, dirs: [`${a}-service/src`, `${a}-service/tests`, `${a}-service/integration-tests`] })),
]

describe('app import boundaries', () => {
  for (const { owner, dirs } of trees) {
    it(`${owner} imports no other app`, () => {
      const offenders: string[] = []
      for (const file of dirs.flatMap(d => walk(join(ROOT, d)))) {
        let src: string
        try {
          src = readFileSync(file, 'utf8')
        } catch {
          continue // removed mid-run; nothing to check
        }
        for (const m of src.matchAll(SPEC_RE)) {
          if (m[2] !== owner) offenders.push(`${relative(ROOT, file)}: ${m[0]}`)
        }
      }
      expect(offenders).toEqual([])
    }, 30_000) // reads every file in the tree; slow under the full parallel suite
  }
})

// On the server a 'use client' module gives references, not values: calling one of its functions throws ("Attempted to
// call x() from the server"), reading one of its constants finds nothing. Only its components may be used there. The
// reader gets the error page or a gap, and neither types nor unit tests see it.
describe('server rendering', () => {
  const ALIAS: Record<string, string> = Object.fromEntries(APPS.map(a => [`@${a}/`, `${a}-service/src/`]))
  const text = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')

  it('takes only components from browser files where a page renders on the server', () => {
    const files = new Set(['infra/shared/store-core/src', ...APPS.map(a => `${a}-service/src`)].flatMap(d => walk(join(ROOT, d))).map(f => relative(ROOT, f)))
    const pick = (base: string) => ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map(e => base + e).find(f => files.has(f)) ?? null
    const resolve = (from: string, spec: string) => {
      if (spec.startsWith('.')) return pick(join(from, '..', spec))
      if (spec.startsWith('@/')) return pick(`infra/shared/store-core/src/${spec.slice(2)}`) ?? pick(`${from.split('/')[0]}/src/${spec.slice(2)}`)
      const alias = Object.keys(ALIAS).find(a => spec.startsWith(a))
      return alias ? pick(ALIAS[alias] + spec.slice(alias.length)) : null
    }
    type Info = { client: boolean; code: string; deps: { to: string; names: string[][]; passedOn: boolean }[] }
    const seen = new Map<string, Info>()
    const read = (f: string): Info => {
      const known = seen.get(f)
      if (known) return known
      const raw = readFileSync(join(ROOT, f), 'utf8')
      const code = text(raw)
      const deps = [...code.matchAll(/(?:^|\n)\s*(import|export)\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]/g)]
        .filter(m => !m[2])
        .flatMap(m => {
          const to = resolve(f, m[4])
          const names = (m[3].match(/\{([^}]*)\}/)?.[1] ?? '').split(',').map(n => n.trim()).filter(n => n && !n.startsWith('type ')).map(n => n.split(/\s+as\s+/))
          return to ? [{ to, names, passedOn: m[1] === 'export' }] : []
        })
      const info = { client: /^['"]use client['"]/.test(code.trimStart()), code: code.replace(/(^|\n)\s*import\s[^'"]*['"][^'"]+['"]/g, ''), deps }
      seen.set(f, info)
      return info
    }
    // From every page, layout and loading screen, following imports until a 'use client' file takes over.
    const queue = [...files].filter(f => /\/(page|layout|loading|not-found|template|default)\.tsx$/.test(f) && !read(f).client)
    const server = new Set(queue)
    for (const f of queue)
      for (const { to } of read(f).deps)
        if (!server.has(to) && !read(to).client) {
          server.add(to)
          queue.push(to)
        }
    expect(server.size).toBeGreaterThan(1000)
    // The browser file a name comes from, also when a plain file passes it on.
    const browserFile = (file: string, name: string): string | null => {
      if (read(file).client) return file
      for (const d of read(file).deps) {
        const passed = d.passedOn && d.names.find(n => (n[1] ?? n[0]) === name)
        if (passed) return browserFile(d.to, passed[0])
      }
      return null
    }
    const bad = queue.flatMap(f =>
      read(f).deps.filter(d => !d.passedOn).flatMap(d =>
        d.names.flatMap(([name, alias]) => {
          const component = name === 'default' || (/^[A-Z]/.test(name) && /[a-z]/.test(name))
          const from = component ? null : browserFile(d.to, name)
          return from && new RegExp(`\\b${alias ?? name}\\b`).test(read(f).code) ? [`${f} uses ${name} of ${from}`] : []
        })
      )
    )
    expect(bad).toEqual([])
  }, 60_000)
})
