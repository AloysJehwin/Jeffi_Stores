import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

const queryOne = vi.fn()
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-user-id': 'a1', 'user-agent': 'Mozilla/5.0 (Macintosh)' }) }))
vi.mock('@/lib/shared/db', () => ({ queryOne: (...a: unknown[]) => queryOne(...a), queryMany: async () => [], query: async () => ({ rows: [] }) }))
vi.mock('@/lib/auth/stored-scopes', () => ({ storedAdminScopes: async () => ['settings:write'] }))
vi.mock('@/lib/auth/plan-gate', () => ({ hasPlanScope: async () => true, planGate: async () => ({}) }))
vi.mock('@/lib/catalog/site-controls', () => ({
  SITE_CONTROLS_DEFAULTS: { shortcuts: new Proxy({}, { get: () => 'mod+shift+x' }) },
  invalidateSiteControlsCache: vi.fn(),
  getSiteControls: async () => ({
    flags: { agentDockEnabled: true, agentWhatsappEnabled: false, replyActionsEnabled: false, replyAutoApply: false, ondeviceSummaryEnabled: false },
    shortcuts: { customShortcuts: '[]' },
  }),
}))
vi.mock('@/components/admin/site-controls/controls', () => ({
  SectionCard: ({ title, children }: { title: string; children: React.ReactNode }) => <section aria-label={title}>{children}</section>,
  ToggleControl: ({ label }: { label: string }) => <div>{label}</div>,
  FullSpan: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  KeyboardShortcutControl: () => null,
}))
vi.mock('@/components/admin/site-controls/CustomShortcutsCard', () => ({ default: () => <div data-testid="custom-shortcuts" /> }))
vi.mock('@/components/admin/site-controls/OpsEmailCard', () => ({ default: () => <div data-testid="ops-email" /> }))
vi.mock('@/lib/shared/ops-email', () => ({ loadOpsEmail: async () => ({ cfg: {}, planHas: () => true }) }))
vi.mock('@/lib/shared/ops-email-config', () => ({ OPS_ATTACHMENTS: {}, OPS_SECTIONS: {}, OPS_SECTION_IDS: [] }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: async () => null }))

import AdminAssistantPanel from '@admin/app/(admin)/admin/settings/_components/AdminAssistantPanel'
import DailyEmailPanel from '@admin/app/(admin)/admin/settings/_components/DailyEmailPanel'

describe('Settings panels moved from Site Controls', () => {
  afterEach(cleanup)

  it('Admin assistant shows the assistant, replies, summaries and shortcuts cards for a settings writer', async () => {
    queryOne.mockResolvedValue({ role: 'manager', scopes: ['settings:write'] })
    render(await AdminAssistantPanel())
    expect(screen.getByTestId('custom-shortcuts')).toBeTruthy()
    expect(screen.getAllByRole('region').length).toBeGreaterThanOrEqual(4)
  })

  it('Admin assistant renders nothing without settings:write', async () => {
    queryOne.mockResolvedValue(null)
    expect(await AdminAssistantPanel()).toBeNull()
  })

  it('Daily email renders the ops email card', async () => {
    queryOne.mockResolvedValue(null)
    render(await DailyEmailPanel())
    expect(screen.getByTestId('ops-email')).toBeTruthy()
  })
})
