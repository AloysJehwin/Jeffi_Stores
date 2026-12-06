import { vi } from 'vitest'

// next-intl answers in English without a provider, as in the unit tier.
vi.mock('next-intl', async () => (await import('../../tests/helpers/next-intl')).client)
vi.mock('next-intl/server', async () => (await import('../../tests/helpers/next-intl')).server)
