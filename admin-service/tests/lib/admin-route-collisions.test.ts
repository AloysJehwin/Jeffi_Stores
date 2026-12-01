import { describe, it, expect } from 'vitest'
import { readdirSync, existsSync } from 'fs'
import { join } from 'path'

// The admin panel is served at the root of its own host (admin.<root>, admin.localhost locally): middleware
// rewrites /x to /admin/x, redirects /admin/x to /x, passes /api/* and Next's own paths through, and sends the
// B2B sign-up pages to the business host. An admin page under one of those paths would be unreachable.
const ADMIN = join(__dirname, '../../src/app/(admin)/admin')
const RESERVED_TOP = new Set(['admin', 'api', '_next', 'static', 'assets'])
const BUSINESS_ONLY = ['signin', 'signup', 'pending']

const segments = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)

describe('admin routes never collide with what the admin host routes elsewhere', () => {
  it('has no top-level admin page on a reserved path', () => {
    expect(segments(ADMIN).filter(s => RESERVED_TOP.has(s))).toEqual([])
  })

  it('has no admin business page on a business-host path', () => {
    const business = join(ADMIN, 'business')
    const found = existsSync(business) ? segments(business).filter(s => BUSINESS_ONLY.some(p => s.startsWith(p))) : []
    expect(found).toEqual([])
  })
})
