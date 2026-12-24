import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

// Each app may import store-core (@/) and its own code, never another app's. Store pods ship without
// the controller, so store-core and the storefront/admin/business apps must not reach @controller/*.
// Tests are held to the same rule: a test that needs another app's code belongs in that app.
// ESLint enforces this on src; this also covers tests and integration-tests, which next lint skips.

const ROOT = join(__dirname, '..', '..', '..', '..')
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
  { owner: 'store-core', dirs: ['packages/store-core/src', 'packages/store-core/tests', 'packages/store-core/integration-tests'] },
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

// A hook of a 'use client' module called while a page renders on the server throws there ("Attempted to call useX()
// from the server"): the reader gets the error page, and neither types nor unit tests see it.
describe('server rendering', () => {
  const ALIAS: Record<string, string> = Object.fromEntries(APPS.map(a => [`@${a}/`, `${a}-service/src/`]))
  const text = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')

  it('calls no browser hook from a file that renders on the server', () => {
    const files = new Set(['packages/store-core/src', ...APPS.map(a => `${a}-service/src`)].flatMap(d => walk(join(ROOT, d))).map(f => relative(ROOT, f)))
    const pick = (base: string) => ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map(e => base + e).find(f => files.has(f)) ?? null
    const resolve = (from: string, spec: string) => {
      if (spec.startsWith('.')) return pick(join(from, '..', spec))
      if (spec.startsWith('@/')) return pick(`packages/store-core/src/${spec.slice(2)}`) ?? pick(`${from.split('/')[0]}/src/${spec.slice(2)}`)
      const alias = Object.keys(ALIAS).find(a => spec.startsWith(a))
      return alias ? pick(ALIAS[alias] + spec.slice(alias.length)) : null
    }
    type Info = { client: boolean; code: string; deps: { to: string; names: string }[] }
    const seen = new Map<string, Info>()
    const read = (f: string): Info => {
      const known = seen.get(f)
      if (known) return known
      const raw = readFileSync(join(ROOT, f), 'utf8')
      const code = text(raw)
      const deps = [...code.matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]/g)]
        .filter(m => !m[1])
        .flatMap(m => {
          const to = resolve(f, m[3])
          return to ? [{ to, names: m[2] }] : []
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
    const bad = queue.flatMap(f =>
      read(f).deps.filter(d => read(d.to).client).flatMap(d =>
        [...d.names.matchAll(/\buse[A-Z]\w*/g)].filter(h => new RegExp(`\\b${h[0]}\\(`).test(read(f).code)).map(h => `${f} calls ${h[0]}()`)
      )
    )
    expect(bad).toEqual([])
  }, 60_000)
})
