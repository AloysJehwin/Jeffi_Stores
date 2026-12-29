import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import glob from 'fast-glob'

// The ecom API is the control plane. Middleware limits it to the platform administrator, but its log
// mode lets cert-carrying calls through, so every route checks for itself too.
// outreachGuard wraps requireAdminScope + isPlatformAdmin, countryPricesGate and mergeGate isPlatformAdmin + hasScope,
// supportGate and requireInfrastructure the controller gate (the controller member's session and area scope;
// infrastructure adds a step-up); the last tests pin that.
const GUARD = /\b(isPlatformAdmin|requireAdminScope|hasScope|ecomOverviewGet|ecomInsightsGet|outreachGuard|countryPricesGate|mergeGate|supportGate|requireInfrastructure)\(/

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

  it('countryPricesGate checks the controller gate, platform admin and the scope itself', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/region/country-prices-access.ts'), 'utf8')
    expect(src).toMatch(/controllerHostRefusal\(/)
    expect(src).toMatch(/isPlatformAdmin\(/)
    expect(src).toMatch(/hasScope\(/)
  })

  it('mergeGate checks the controller gate, platform admin and the scope itself', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/customers/merge-access.ts'), 'utf8')
    expect(src).toMatch(/controllerHostRefusal\(/)
    expect(src).toMatch(/isPlatformAdmin\(/)
    expect(src).toMatch(/hasScope\(/)
  })

  it('supportGate checks the controller member session and support scope itself', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/owner-support/access.ts'), 'utf8')
    expect(src).toMatch(/requireController\(/)
  })

  it('requireInfrastructure checks the controller member session, scope and step-up itself', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'controller-service/src/lib/infrastructure/access.ts'), 'utf8')
    expect(src).toMatch(/requireController\(/)
    const gate = fs.readFileSync(path.join(process.cwd(), 'infra/shared/store-core/src/lib/controller-auth/gate.ts'), 'utf8')
    expect(gate).toMatch(/controllerStepUpVerdict\(/)
  })
})
