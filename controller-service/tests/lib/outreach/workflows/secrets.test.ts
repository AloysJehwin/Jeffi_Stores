import { afterEach, describe, expect, it, vi } from 'vitest'
import { listSecretNames, resolveSecrets } from '@controller/lib/outreach/workflows/secrets'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('workflow secrets', () => {
  it('resolves only prefixed env values, leaving missing and bad names absent', () => {
    vi.stubEnv('WORKFLOW_SECRET_A_B', 'v1')
    vi.stubEnv('WORKFLOW_SECRET_EMPTY', '')
    vi.stubEnv('OTHER_KEY', 'v2')
    expect(resolveSecrets(['A_B', 'EMPTY', 'OTHER_KEY', 'lower'])).toEqual({ A_B: 'v1' })
    expect(resolveSecrets([])).toEqual({})
  })

  it('lists the names that are set, never a value', () => {
    vi.stubEnv('WORKFLOW_SECRET_Z_TOKEN', 'z')
    vi.stubEnv('WORKFLOW_SECRET_N8N_TOKEN', 'n')
    vi.stubEnv('WORKFLOW_SECRET_UNSET', '')
    expect(listSecretNames()).toEqual(['N8N_TOKEN', 'Z_TOKEN'])
  })
})
