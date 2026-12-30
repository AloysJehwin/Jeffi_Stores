import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

// No white page: each Next app has a global-error.tsx and a root error.tsx, and every layout in the first two levels of
// its app folder (each route group's shell) has an error.tsx beside it, so a fault shows inside that shell. A new route
// group fails here until it has one. All of them draw the shared fault pages (components/shared/fault).
// A page older than a release reloads by itself instead, with the same reach: every app's root layout mounts the watch
// (FaultWatch) and answers the health route it asks for the server's release.

const ROOT = join(__dirname, '..', '..', '..', '..', '..')
const APPS = ['admin', 'storefront', 'business', 'controller', 'showcase'] as const

/** Folders under src/app, at most two levels down, that hold a layout.tsx (the root layout is global-error's). */
function shells(dir: string, depth = 0): string[] {
  if (depth > 2 || !existsSync(dir)) return []
  return readdirSync(dir).flatMap(name => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return name === 'api' || name.startsWith('_') ? [] : shells(full, depth + 1)
    return name === 'layout.tsx' && depth > 0 ? [dir] : []
  })
}

const SHELL = join(ROOT, 'infra', 'shared', 'store-core', 'src', 'app-shell', 'RootLayout.tsx')
const watches = (src: string) => src.includes("from '@/components/shared/fault/FaultWatch'") && src.includes('<FaultWatch />')

const drawsShared = (file: string, page: 'FaultPage' | 'GlobalFault') => {
  const src = readFileSync(file, 'utf8')
  return src.startsWith("'use client'") && src.includes(`@/components/shared/fault/${page}`)
}

describe('error pages', () => {
  for (const app of APPS) {
    const appDir = join(ROOT, `${app}-service`, 'src', 'app')

    it(`${app} has global-error.tsx and a root error.tsx`, () => {
      expect(drawsShared(join(appDir, 'global-error.tsx'), 'GlobalFault')).toBe(true)
      expect(drawsShared(join(appDir, 'error.tsx'), 'FaultPage')).toBe(true)
    })

    it(`${app}: a page older than the release reloads by itself (the watch in the root layout, its health route)`, () => {
      const layout = readFileSync(join(appDir, 'layout.tsx'), 'utf8')
      expect(watches(layout) || (layout.includes("from '@/app-shell/RootLayout'") && watches(readFileSync(SHELL, 'utf8')))).toBe(true)
      expect(readFileSync(join(appDir, 'api', 'health', 'route.ts'), 'utf8')).toContain("export { GET } from '@/app-shell/probes/health'")
    })

    it(`${app}: every route group's shell has an error page`, () => {
      const missing = shells(appDir)
        .filter(dir => !existsSync(join(dir, 'error.tsx')) || !drawsShared(join(dir, 'error.tsx'), 'FaultPage'))
        .map(dir => relative(ROOT, dir))
      expect(missing).toEqual([])
    })
  }

  it('finds the shells it guards', () => {
    expect(shells(join(ROOT, 'admin-service', 'src', 'app')).map(d => relative(ROOT, d))).toContain(join('admin-service', 'src', 'app', '(admin)', 'admin'))
  })
})
