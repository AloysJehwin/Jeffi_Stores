import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import glob from 'fast-glob'

// The ecom API is the control plane. Middleware limits it to the platform administrator, but its log
// mode lets cert-carrying calls through, so every route checks for itself too.
// outreachGuard wraps requireAdminScope + isPlatformAdmin, supportGate and requireInfrastructure the controller gate
// (platform administrator, owner email, controller session; infrastructure adds a step-up); the last tests pin that.
const GUARD = /\b(isPlatformAdmin|requireAdminScope|hasScope|ecomOverviewGet|ecomInsightsGet|outreachGuard|supportGate|requireInfrastructure)\(/

describe('ecom admin routes guard themselves', () => {
  const files = glob.sync('controller-service/src/app/api/\\(admin\\)/admin/ecom/**/route.ts', { cwd: process.cwd() })

  it('finds the ecom routes', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  it('every route calls a platform or scope guard', () => {
    const unguarded = files.filter(f => !GUARD.test(fs.readFileSync(path.join(process.cwd(), f), 'utf8')))
    expect(unguarded).toEqual([])
  })

  it('ecomInsightsGet checks the scope and platform admin itself', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/overviews/ecom-insights.ts'), 'utf8')
    expect(src).toMatch(/requireAdminScope\(/)
    expect(src).toMatch(/isPlatformAdmin\(/)
  })

  it('outreachGuard checks the scope and platform admin itself', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/outreach/guard.ts'), 'utf8')
    expect(src).toMatch(/requireAdminScope\(/)
    expect(src).toMatch(/isPlatformAdmin\(/)
  })

  it('supportGate checks the controller gate (platform administrator, owner email, controller session) itself', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/owner-support/access.ts'), 'utf8')
    expect(src).toMatch(/controllerApiVerdict\(/)
    expect(src).toMatch(/controllerSessionVerdict\(/)
  })

  it('requireInfrastructure checks the controller owner gate and the step-up itself', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/infrastructure/access.ts'), 'utf8')
    expect(src).toMatch(/controllerApiVerdict\(/)
    expect(src).toMatch(/controllerSessionVerdict\(/)
    const gate = fs.readFileSync(path.join(process.cwd(), 'packages/store-core/src/lib/auth/controller-access.ts'), 'utf8')
    expect(gate).toMatch(/isPlatformAdmin\(/)
  })
})
