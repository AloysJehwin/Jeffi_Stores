import { describe, it, expect } from 'vitest'
import fs from 'fs'
import glob from 'fast-glob'
import { ADMIN_SCOPES, minRoleFor } from '@/lib/auth/scopes'

/**
 * The role ceiling lives in one place: a scope's minRole (ADMIN_SCOPES), applied by hasScope. Owner areas check an
 * Owner scope, never the role. A route that checks the role with isPlatformOwner must be listed here with its reason.
 */
const ROOT = 'admin-service/src/app/api/(admin)/admin/'
const ROLE_CHECK_ALLOWED: Record<string, string> = {
  'settings/providers/route.ts': 'flagship read on top of credentials:read: the platform owner, not a role ceiling',
  'products/[id]/route.ts': 'hard delete of a product, outside the Settings matrix',
  'draft-locks/route.ts': 'taking over another admin’s draft, outside the Settings matrix',
  'draft-locks/[resourceType]/[resourceId]/route.ts': 'taking over another admin’s draft, outside the Settings matrix',
  'agent/proposed-tools/[id]/approve/route.ts': 'approving a tool the assistant wrote, outside the Settings matrix',
  'users/[id]/resend-certificate/route.ts': 'certificate code; its path is gated on team:read',
  'orders/[id]/payment-status/route.ts': 'status override, outside the Settings matrix',
}

// Owner areas of the Settings matrix: each route checks one of these scopes.
const OWNER_AREAS: Record<string, string[]> = {
  'users/route.ts': ['team:write'],
  'users/[id]/route.ts': ['team:write'],
  'users/[id]/certificates/route.ts': ['team:write'],
  'users/[id]/certificates/[certId]/route.ts': ['team:write'],
  'team/overview/route.ts': ['team:read'],
  'team/insights/route.ts': ['team:read'],
  'cli/tokens/route.ts': ['team:read'],
  'cli/tokens/[id]/route.ts': ['team:write'],
  'settings/providers/route.ts': ['credentials:read', 'credentials:write'],
  'settings/ai-enrichment/route.ts': ['credentials:read', 'credentials:write'],
  'integrations/razorpay/route.ts': ['credentials:write'],
  'integrations/ship24/route.ts': ['credentials:write'],
  'integrations/phonepe/route.ts': ['credentials:write'],
  'integrations/oauth-app/[family]/route.ts': ['credentials:write'], // reads derive credentials:read from it
  'integrations/meta-app/route.ts': ['credentials:read', 'credentials:write'],
  'service-accounts/route.ts': ['service_accounts:read', 'service_accounts:write'],
  // Controls: the store owner alone, through controlsOwner (controls/access.ts), which also refuses a controller session.
  'controls/route.ts': ['controls:read', 'controls:write'],
  'controls/rollback/route.ts': ['controls:read', 'controls:write'],
  'controls/jobs/[id]/route.ts': ['controls:read'],
  'controls/attribute-values/route.ts': ['controls:read'],
}

const read = (rel: string) => fs.readFileSync(ROOT + rel, 'utf8')
const ownerRoleCheck = (src: string) =>
  /import\s*\{[^}]*\bisPlatformOwner\b[^}]*\}\s*from\s*'@\/lib\/auth\/scopes'/.test(src) && /\bisPlatformOwner\(/.test(src)

describe('admin role ceiling', () => {
  // Reads every admin route file: slower than the 5 s default under a full run.
  it('no admin route checks the owner role except the listed ones', { timeout: 30000 }, () => {
    const files = glob.sync('**/route.ts', { cwd: ROOT })
    const found = files.filter(f => ownerRoleCheck(read(f))).sort()
    expect(found).toEqual(Object.keys(ROLE_CHECK_ALLOWED).sort())
  })

  it('every Owner area route checks its Owner scope', () => {
    const missing = Object.entries(OWNER_AREAS).flatMap(([file, scopes]) =>
      scopes.filter(s => !read(file).includes(`'${s}'`)).map(s => `${file} lacks ${s}`)
    )
    expect(missing).toEqual([])
  })

  it('every scope an Owner area checks is Owner-only', () => {
    const scopes = [...new Set(Object.values(OWNER_AREAS).flat())]
    expect(scopes.filter(s => minRoleFor(s) !== 'super_admin')).toEqual([])
  })

  it('lets every Controls handler through the owner gate alone', () => {
    const files = glob.sync('controls/**/route.ts', { cwd: ROOT })
    const handlers = (src: string) => (src.match(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g) ?? []).length
    const gates = (src: string) => (src.match(/controlsOwner\(request, 'controls:(?:read|write)'\)/g) ?? []).length
    expect(files.length).toBeGreaterThanOrEqual(4)
    expect(files.filter(f => handlers(read(f)) !== gates(read(f)))).toEqual([])
    expect(read('controls/access.ts')).toMatch(/isStoreOwner\(admin\.role\) && hasScope\(admin\.role, admin\.scopes, scope\)/)
  })

  it('ranks the Manager settings above Staff', () => {
    const manager = ['settings:write', 'inflation:read', 'inflation:write', 'audit:read']
    expect(manager.filter(s => minRoleFor(s) !== 'admin')).toEqual([])
    expect(ADMIN_SCOPES.filter(s => s.minRole && s.platformOnly).map(s => s.key)).toEqual([])
  })
})
