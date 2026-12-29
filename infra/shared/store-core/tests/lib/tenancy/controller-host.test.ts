import { afterEach, describe, expect, it, vi } from 'vitest'
import { isControllerHost } from '@/lib/tenancy/admin-host'
import { controllerHostFor } from '@/lib/tenancy/controller-paths'

afterEach(() => vi.unstubAllEnvs())

describe('controller host', () => {
  it('is controller.<root> and nothing else by default', () => {
    vi.stubEnv('PLATFORM_ROOT_DOMAIN', 'jeffistores.in')
    vi.stubEnv('CONTROLLER_PUBLIC_URL', '')
    expect(isControllerHost('controller.jeffistores.in')).toBe(true)
    expect(isControllerHost('controller.localhost:3000')).toBe(true)
    expect(isControllerHost('controller-teststore.jeffistores.in')).toBe(false)
    expect(isControllerHost('')).toBe(false)
    expect(controllerHostFor('admin.jeffistores.in', 'jeffistores.in')).toBe('controller.jeffistores.in')
  })

  it("adds CONTROLLER_PUBLIC_URL's host (the Razer test store's controller)", () => {
    vi.stubEnv('PLATFORM_ROOT_DOMAIN', 'jeffistores.in')
    vi.stubEnv('CONTROLLER_PUBLIC_URL', 'https://controller-teststore.jeffistores.in')
    expect(isControllerHost('Controller-TestStore.jeffistores.in:443')).toBe(true)
    expect(isControllerHost('controller.jeffistores.in')).toBe(true)
    expect(isControllerHost('admin-teststore.jeffistores.in')).toBe(false)
    expect(controllerHostFor('admin.jeffistores.in', 'jeffistores.in')).toBe('controller-teststore.jeffistores.in')
    expect(controllerHostFor('admin.localhost:3000', 'jeffistores.in')).toBe('controller.localhost:3000')
  })

  it('ignores a CONTROLLER_PUBLIC_URL that is not a URL', () => {
    vi.stubEnv('CONTROLLER_PUBLIC_URL', 'not a url')
    expect(isControllerHost('not a url')).toBe(false)
  })
})
