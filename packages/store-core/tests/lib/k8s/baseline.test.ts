import { describe, it, expect } from 'vitest'
import { renderTenantWorkload } from '@/lib/k8s/tenant-workload'
import { rollout, scaling } from '@/lib/k8s/baseline'

const hosts = ['acme.jeffistores.in', 'admin-acme.jeffistores.in']
const render = (extra: Record<string, unknown> = {}) => renderTenantWorkload({ slug: 'acme', plan: 'basic', hosts, layout: 'services', ...extra }) as any[]
const dep = (objs: any[], name: string) => objs.find(o => o.kind === 'Deployment' && o.metadata.name === name)
const pod = (objs: any[], name: string) => dep(objs, name).spec.template.spec
const APPS = ['acme-storefront-service', 'acme-admin-service', 'acme-messaging-service', 'acme-document-service']
const db = { mode: 'dedicated' as const, class: 'db.t4g.small', storageGb: 20, multiAz: false }
const one = { replicas: 1, maxReplicas: 1, size: 'S' as const }
const rds = {
  node: { placement: 'dedicated' as const, type: 't4g.medium', count: 1 },
  db,
  services: { storefront: one, admin: one, business: one, messaging: one, documents: one },
}

describe('store pod baseline', () => {
  it('runs every app container and redis non-root with nothing to escalate to', () => {
    const objs = render()
    for (const name of [...APPS, 'redis']) {
      const p = pod(objs, name)
      expect(p.securityContext).toMatchObject({ runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } })
      expect(p.automountServiceAccountToken).toBe(false)
      expect(p.containers[0].securityContext).toEqual({ allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } })
    }
    expect(pod(objs, 'redis').securityContext).toMatchObject({ runAsUser: 999, runAsGroup: 1000 })
  })

  it('probes liveness and readiness apart, and reads the telemetry ConfigMap if there is one', () => {
    const objs = render()
    for (const name of APPS) {
      const c = pod(objs, name).containers[0]
      const [live, ready] = c.ports[0].containerPort === 3000 ? ['/api/health', '/api/ready'] : ['/healthz', '/readyz']
      expect([c.startupProbe.httpGet.path, c.livenessProbe.httpGet.path, c.readinessProbe.httpGet.path]).toEqual([live, live, ready])
      expect(c.envFrom[0]).toEqual({ configMapRef: { name: 'jeffi-telemetry', optional: true } })
    }
  })

  it('leaves a node-mode store, database and apps alike, unclassified until asked', () => {
    const objs = render()
    for (const name of [...APPS, 'redis', 'acme-postgres']) expect(pod(objs, name).priorityClassName).toBeUndefined()
    expect(pod(objs, 'acme-postgres').securityContext).toBeUndefined()
    expect(pod(objs, 'acme-postgres').containers[0].securityContext).toBeUndefined()
  })

  it('classes the whole store once the database may restart', () => {
    const objs = render({ nodeDbBaseline: true })
    for (const name of [...APPS, 'redis', 'acme-postgres']) expect(pod(objs, name).priorityClassName).toBe('jeffi-tenant')
    expect(pod(objs, 'acme-postgres').containers[0].securityContext).toEqual({ allowPrivilegeEscalation: false })
  })

  it('keeps store root filesystems writable until asked', () => {
    const objs = render()
    for (const name of [...APPS, 'redis']) {
      expect(pod(objs, name).containers[0].securityContext.readOnlyRootFilesystem).toBeUndefined()
      expect((pod(objs, name).volumes ?? []).map((v: any) => v.name)).not.toContain('next-cache')
    }
    expect(pod(objs, 'redis').volumes).toBeUndefined()
  })

  it('gives a read-only pod somewhere to write', () => {
    const objs = render({ readOnlyRootFs: true })
    for (const name of [...APPS, 'redis']) expect(pod(objs, name).containers[0].securityContext.readOnlyRootFilesystem).toBe(true)
    for (const name of APPS) {
      const c = pod(objs, name).containers[0]
      expect(c.env).toContainEqual({ name: 'HOME', value: '/tmp' })
      expect(c.volumeMounts.map((m: any) => m.mountPath)).toContain('/tmp')
    }
    expect(pod(objs, 'acme-admin-service').containers[0].volumeMounts).toContainEqual({ name: 'next-cache', mountPath: '/app/admin-service/.next/cache' })
    expect(pod(objs, 'acme-admin-service').volumes.map((v: any) => v.name)).toContain('next-cache')
    expect(pod(objs, 'acme-messaging-service').volumes.map((v: any) => v.name)).not.toContain('next-cache')
    expect(pod(objs, 'redis').containers[0].volumeMounts).toEqual([{ name: 'data', mountPath: '/data' }])
  })

  it('leaves the old all-in-one app writable', () => {
    const objs = render({ layout: 'controller', readOnlyRootFs: true })
    expect(pod(objs, 'acme-controller-service').containers[0].securityContext.readOnlyRootFilesystem).toBeUndefined()
  })

  it('classes a store with a managed database straight away', () => {
    const objs = render({ compute: rds })
    for (const name of [...APPS, 'redis']) expect(pod(objs, name).priorityClassName).toBe('jeffi-tenant')
    expect(dep(objs, 'acme-postgres')).toBeUndefined()
  })
})

describe('rollout and scaling', () => {
  const svc = (replicas: number, maxReplicas: number) => ({ replicas, maxReplicas, size: 'S' as const })
  const step = (k: 'storefront' | 'admin', r: number, max: number) => rollout(k, svc(r, max)).rollingUpdate

  it('takes no copy down first unless the autoscaler may have filled the servers', () => {
    expect(step('storefront', 1, 1)).toEqual({ maxUnavailable: 0, maxSurge: 1 })
    expect(step('admin', 2, 2)).toEqual({ maxUnavailable: 0, maxSurge: 1 })
    expect(step('admin', 2, 4)).toEqual({ maxUnavailable: 1, maxSurge: 1 })
    expect(step('admin', 1, 1)).toEqual({ maxUnavailable: 1, maxSurge: 0 })
  })

  it('scales on CPU, and on memory only near the pod limit', () => {
    const hpa = scaling('ns', 'x', {}, svc(1, 3), 1024).find(o => o.kind === 'HorizontalPodAutoscaler') as any
    expect(hpa.spec.metrics.map((m: any) => m.resource.target)).toEqual([
      { type: 'Utilization', averageUtilization: 70 },
      { type: 'AverageValue', averageValue: '870Mi' },
    ])
    expect(hpa.spec.behavior.scaleDown.stabilizationWindowSeconds).toBe(300)
    expect(scaling('ns', 'x', {}, svc(1, 1), 1024)).toEqual([])
  })
})
