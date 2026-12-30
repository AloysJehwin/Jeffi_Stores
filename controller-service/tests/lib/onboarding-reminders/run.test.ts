import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The hourly onboarding_reminders job (lib/onboarding-reminders/run.ts) over a fake pool: SQL is answered by fragment.

const st = vi.hoisted(() => ({ calls: [] as { sql: string; params: any[] }[], rows: [] as any[], claim: true, paused: false, busy: 0 }))
const query = vi.hoisted(() =>
  vi.fn(async (sql: string, params: any[] = []) => {
    st.calls.push({ sql, params })
    // The claim also reads owners (suppression check), so it is matched first.
    if (sql.includes('pg_try_advisory_lock')) return { rows: [{ ok: st.busy-- <= 0 }] }
    if (sql.includes('INSERT INTO onboarding_reminders')) return { rows: st.claim ? [{ token: `tok-${params[0]}` }] : [] }
    if (sql.includes('FROM platform_automations')) return { rows: st.paused ? [{ enabled: false }] : [] }
    if (sql.includes('FROM owners o')) return { rows: st.rows }
    return { rows: [] }
  })
)
const release = vi.hoisted(() => vi.fn())
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query, connect: async () => ({ query, on: () => {}, off: () => {}, release }) }) }))
const send = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/ecom-emails', () => ({ sendOnboardingReminderEmail: send, renderOnboardingReminderEmail: vi.fn() }))
vi.mock('@/lib/email/recipient', () => ({
  mailFor: vi.fn(async () => ({ locale: 'en', t: Object.assign((k: string) => k, { markup: (k: string) => k }) })),
  writeMail: vi.fn(),
}))
vi.mock('@jeffi/i18n/load', () => ({ getTranslator: vi.fn(async () => (k: string) => k) }))

import { outreachSystemEmail } from '@/lib/auth/system-owners'
import { BATCH, runOnboardingReminders } from '@controller/lib/onboarding-reminders/run'

const now = new Date('2026-12-17T08:00:00Z')
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
const row = (id: string, over: any = {}) => ({
  owner_id: id, email: `${id}@example.com`, name: 'Asha', preferred_locale: 'hi', status: 'draft', current_step: 6, step_key: 'bank',
  draft_created_at: hoursAgo(100), draft_updated_at: hoursAgo(30), sent: [], ...over,
})

describe('runOnboardingReminders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    st.calls = []
    st.rows = []
    st.claim = true
    st.paused = false
    st.busy = 0
    vi.stubEnv('SERVICE_AUTH_SECRET', 'test-secret')
    send.mockResolvedValue({ messageId: 'm1' })
  })

  afterEach(() => vi.unstubAllEnvs())

  it('does nothing outside 9:00 to 20:00 IST', async () => {
    const run = await runOnboardingReminders(new Date('2026-12-17T16:00:00Z'))
    expect(run).toMatchObject({ window: false, sent: 0 })
    expect(query).not.toHaveBeenCalled()
  })

  it('claims then mails a due owner with the tagged link and the unsubscribe link', async () => {
    st.rows = [row('a'), row('b', { sent: [{}, {}].map((_, i) => ({ number: i + 1, draft_updated_at: hoursAgo(30), sent_at: hoursAgo(40) })) }), row('outreach-system', { email: outreachSystemEmail() })]
    const run = await runOnboardingReminders(now)
    expect(run).toMatchObject({ window: true, candidates: 3, sent: 1, failed: 0 })
    const claim = st.calls.find(c => c.sql.includes('INSERT INTO onboarding_reminders'))!
    expect(claim.params.slice(0, 2)).toEqual(['a', 1])
    const mail = send.mock.calls[0][0]
    expect(mail).toMatchObject({ to: 'a@example.com', ownerId: 'a', locale: 'en' })
    // The button goes through the signed click link; the tagged onboarding URL is its target.
    const tracked = new URL(mail.cta.href)
    expect(tracked.pathname).toBe('/api/ecom/m/c/tok-a')
    const url = new URL(tracked.searchParams.get('u')!)
    expect(url.pathname).toBe('/onboard')
    expect(Object.fromEntries(url.searchParams)).toEqual({ utm_source: 'onboarding_reminder', utm_medium: 'email', utm_campaign: 'reminder_1' })
    expect(mail.unsubscribeUrl).toBe(`${tracked.origin}/api/ecom/m/u/tok-a`)
    expect(mail.openPixelUrl).toBe(`${tracked.origin}/api/ecom/m/o/tok-a`)
  })

  it('sends nothing while the switch is off', async () => {
    st.rows = [row('a')]
    st.paused = true
    expect(await runOnboardingReminders(now)).toMatchObject({ window: true, paused: true, sent: 0 })
    expect(send).not.toHaveBeenCalled()
  })

  it('waits for a campaign run to end before it reads who is due, and gives its turn back', async () => {
    vi.useFakeTimers()
    try {
      st.rows = [row('a')]
      st.busy = 2
      const run = runOnboardingReminders(now)
      await vi.advanceTimersByTimeAsync(1_500)
      expect(st.calls.some(c => c.sql.includes('FROM owners o'))).toBe(false)
      // Asked twice, and no connection kept in between.
      expect(release).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(await run).toMatchObject({ sent: 1 })
      expect(st.calls.at(-1)!.sql).toContain('pg_advisory_unlock')
      expect(release).toHaveBeenCalledWith(false)

      st.busy = Infinity
      const never = expect(runOnboardingReminders(now)).rejects.toThrow('wait for the next hour')
      await vi.advanceTimersByTimeAsync(120_000)
      await never
      expect(send).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('skips an owner another run already claimed', async () => {
    st.rows = [row('a')]
    st.claim = false
    expect((await runOnboardingReminders(now)).sent).toBe(0)
    expect(send).not.toHaveBeenCalled()
  })

  it('releases the claim when the send fails so the next run retries', async () => {
    st.rows = [row('a')]
    send.mockRejectedValue(new Error('ses down'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const run = await runOnboardingReminders(now)
    expect(run).toMatchObject({ sent: 0, failed: 1 })
    expect(st.calls.some(c => c.sql.includes('DELETE FROM onboarding_reminders') && c.params[0] === 'a' && c.params[1] === 1)).toBe(true)
  })

  it('sends at most 200 a run', async () => {
    st.rows = Array.from({ length: BATCH + 25 }, (_, i) => row(`o${i}`))
    expect((await runOnboardingReminders(now)).sent).toBe(BATCH)
    expect(send).toHaveBeenCalledTimes(BATCH)
  })
})
