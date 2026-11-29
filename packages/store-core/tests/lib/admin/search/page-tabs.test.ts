import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PAGE_TABS } from '@/lib/admin/search/page-tabs'

// The repo root is process.cwd(), as in the other tests that read source files.
const root = process.cwd()
const ADMIN_ROUTES = join(root, 'admin-service/src/app/(admin)/admin')
const ECOM_ROUTES = join(root, 'controller-service/src/app/(admin)/admin/ecom')
const SHARED = [join(root, 'packages/store-core/src/components/admin'), join(root, 'packages/store-core/src/lib')]

const cache = new Map<string, string>()
function sources(dir: string): string {
  const hit = cache.get(dir)
  if (hit !== undefined) return hit
  const parts: string[] = []
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules') continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.tsx?$/.test(e.name)) parts.push(readFileSync(p, 'utf8'))
    }
  }
  walk(dir)
  const text = parts.join('\n')
  cache.set(dir, text)
  return text
}

const routeDir = (key: string) =>
  key.startsWith('/admin/ecom/') ? join(ECOM_ROUTES, key.slice('/admin/ecom/'.length)) : join(ADMIN_ROUTES, key.slice('/admin/'.length))

describe('PAGE_TABS', () => {
  const pages = Object.entries(PAGE_TABS)

  it('keys are bare /admin/ paths', () => {
    for (const [key] of pages) {
      expect(key.startsWith('/admin/'), key).toBe(true)
      expect(key.includes('?'), key).toBe(false)
    }
  })

  it('every page has tabs with a unique id and a non-empty label', () => {
    for (const [key, tabs] of pages) {
      expect(tabs.length, key).toBeGreaterThan(0)
      const ids = tabs.map(t => t.id)
      expect(new Set(ids).size, `${key} has duplicate tab ids`).toBe(ids.length)
      for (const t of tabs) {
        expect(t.id.trim(), key).not.toBe('')
        expect(t.label.trim(), `${key} / ${t.id}`).not.toBe('')
      }
    }
  })

  it('explicit hrefs point back at their page', () => {
    for (const [key, tabs] of pages) {
      for (const t of tabs) if (t.href) expect(t.href.split('?')[0], `${key} / ${t.id}`).toBe(key)
    }
  })

  it('every page route exists, and every tab id without an href is still in the source', () => {
    const shared = SHARED.map(sources).join('\n')
    for (const [key, tabs] of pages) {
      const dir = routeDir(key)
      expect(existsSync(dir), `${key}: no route folder at ${dir}`).toBe(true)
      const scope = `${sources(key.startsWith('/admin/ecom/') ? ECOM_ROUTES : dir)}\n${shared}`
      for (const t of tabs) {
        if (t.href) continue
        expect(scope.includes(`'${t.id}'`) || scope.includes(`"${t.id}"`), `${key}: tab id "${t.id}" not found in source`).toBe(true)
      }
    }
  })
})
