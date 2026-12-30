import { describe, it, expect } from 'vitest'
import {
  traefikCertToPem,
  parseTraefikCertInfo,
  clientCertFromProxy,
  TRAEFIK_CERT_HEADER,
  TRAEFIK_CERT_INFO_HEADER,
} from '@/lib/tenancy/edge-client-cert'
import { CRON_JOBS, cronSchedule, inProcessCronEnabled } from '@/lib/shared/cron-jobs'
import { legacySpecFor } from '@/lib/compute/legacy'

const B64 = 'MIIB' + 'A'.repeat(130) + '=='

describe('traefik client cert adapter', () => {
  it('rebuilds a PEM from the url-escaped leaf, ignoring the chain', () => {
    const pem = traefikCertToPem(encodeURIComponent(`${B64},MIICchain`))!
    expect(pem.startsWith('-----BEGIN CERTIFICATE-----\nMIIB')).toBe(true)
    expect(pem.split('\n').every(l => l.length <= 64)).toBe(true)
    expect(pem).not.toContain('chain')
  })

  it('rejects junk', () => {
    expect(traefikCertToPem('%E0%A4%A')).toBeNull()
    expect(traefikCertToPem('<script>')).toBeNull()
    expect(traefikCertToPem('')).toBeNull()
  })

  it('parses the leaf CN and converts the decimal serial to hex', () => {
    const info = encodeURIComponent(
      'Subject="CN=alice,O=Acme";Issuer="CN=CA";SerialNumber="255";NB="1";NA="2",Subject="CN=ca"'
    )
    expect(parseTraefikCertInfo(info)).toEqual({ serial: 'FF', commonName: 'alice' })
    expect(parseTraefikCertInfo(encodeURIComponent('SerialNumber="4096"')).serial).toBe('1000')
  })

  it('only trusts traefik headers when traefik is the configured proxy', () => {
    const h = new Headers({
      [TRAEFIK_CERT_INFO_HEADER]: encodeURIComponent('Subject="CN=mallory";SerialNumber="1"'),
      'x-client-cert-serial': 'ABCD',
    })
    expect(clientCertFromProxy(h, 'nginx')).toMatchObject({ serial: 'ABCD', commonName: null })
    expect(clientCertFromProxy(h, 'traefik')).toMatchObject({ serial: '01', commonName: 'mallory' })
    expect(clientCertFromProxy(new Headers({ [TRAEFIK_CERT_HEADER]: B64 }), 'traefik').pem).toContain(
      'BEGIN CERTIFICATE'
    )
  })
})

describe('cron scheduling for k8s', () => {
  it('honours the IN_PROCESS_CRON kill switch', () => {
    expect(inProcessCronEnabled({})).toBe(true)
    expect(inProcessCronEnabled({ IN_PROCESS_CRON: 'false' })).toBe(false)
  })

  it('maps every job to a valid 5-field schedule', () => {
    for (const job of CRON_JOBS) expect(cronSchedule(job).split(' ')).toHaveLength(5)
    const by = Object.fromEntries(CRON_JOBS.map(j => [j.id, cronSchedule(j)]))
    expect(by.cancel_stale_orders).toBe('* * * * *')
    expect(by.provisioning_worker).toBe('* * * * *')
    expect(by.delhivery_sync).toBe('*/10 * * * *')
    expect(by.daily_briefing).toBe('3 * * * *')
    expect(by.provisioning_reconcile).toMatch(/^\d+ \* \* \* \*$/)
  })
})

describe('compute tiers', () => {
  it('places basic (node mode) and paid tiers on dedicated nodes', () => {
    expect(legacySpecFor('basic').node.placement).toBe('dedicated')
    expect(legacySpecFor('basic').db.mode).toBe('node')
    for (const p of ['growth', 'pro', 'enterprise']) expect(legacySpecFor(p).node.placement).toBe('dedicated')
    expect(legacySpecFor('unknown')).toEqual(legacySpecFor('basic'))
  })
})

describe("the cron runner's list and its stand-in CronJobs", () => {
  it('match the CRON_JOBS registry (run: npx tsx infra/deploy/k8s/gen-cronjobs.ts)', async () => {
    const { readFileSync } = await import('node:fs')
    const { renderCronJobs, renderRunnerJobs, CRONJOBS_PATH, RUNNER_JOBS_PATH } = await import('../../../../infra/deploy/k8s/gen-cronjobs')
    const rendered = renderCronJobs()
    expect(readFileSync(CRONJOBS_PATH, 'utf8')).toBe(rendered)
    expect(readFileSync(RUNNER_JOBS_PATH, 'utf8')).toBe(renderRunnerJobs())
    // Started by the runner: a CronJob that is not suspended would start its job a second time.
    expect(rendered.match(/^  suspend: true$/gm)).toHaveLength(CRON_JOBS.length)
    // Tenant-scoped jobs run through the per-tenant fan-out (POST /api/cron/fanout); platform-only
    // jobs call their own route directly.
    for (const job of CRON_JOBS) {
      const expected =
        job.tenantScope !== null
          ? `infra/deploy/k8s-cron.mjs ${job.id} POST /api/cron/fanout`
          : `infra/deploy/k8s-cron.mjs ${job.id} ${job.method} ${job.path}`
      expect(rendered).toContain(expected)
    }
  })

  it('a run is over before its next one, and before the runner is made to go', async () => {
    const { readFileSync } = await import('node:fs')
    const { runnerJobs, RUNNER_JOBS_PATH } = await import('../../../../infra/deploy/k8s/gen-cronjobs')
    const jobs = runnerJobs()
    expect(jobs.map(j => j.id)).toEqual(CRON_JOBS.map(j => j.id))
    expect(jobs.filter(j => j.limitS >= j.everyS)).toEqual([])
    const manifest = readFileSync(RUNNER_JOBS_PATH.replace('cron-jobs.json', 'k8s/platform/45-cron-runner.yaml'), 'utf8')
    expect(Number(/terminationGracePeriodSeconds: (\d+)/.exec(manifest)?.[1])).toBeGreaterThan(Math.max(...jobs.map(j => j.limitS)))
  })
})

describe('the alert rules in Coroot', () => {
  it('can fire, and come with every release', async () => {
    const { readFileSync } = await import('node:fs')
    const { RUNNER_JOBS_PATH } = await import('../../../../infra/deploy/k8s/gen-cronjobs')
    const text = (f: string) => readFileSync(RUNNER_JOBS_PATH.replace('cron-jobs.json', f), 'utf8')
    const rules = text('k8s/platform/51-monitoring.yaml').split('alertingRules:')[1]
    expect(rules).not.toContain('$') // Coroot reads it as an environment variable
    const own = rules.split(/^ {8}- id: /m).slice(1)
    expect(own.map(r => r.split('\n')[0])).toEqual(['disk-nearly-full', 'node-link-slow'])
    for (const r of own) expect(r).toContain('selector: { type: all }') // without one its alerts close at every check
    expect(rules).toMatch(/id: dns-nxdomain-errors, selector: \{ type: applications/) // ours, not the cluster's own DNS server
    expect(text('k8s/bootstrap/rollout.sh')).toContain('k8s/platform/51-monitoring.yaml')
  })
})
