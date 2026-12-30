import type { ServiceName, ServiceSpec } from '@/lib/compute/spec'
import { surges } from '@/lib/compute/validate'
import type { K8sObject } from './client'

// The production baseline of a store's pods (tenant-workload.ts renders them). The platform's manifests carry the
// same: infra/docs/plans/infra/K8S_WORKLOADS.md.

/** Defined in infra/deploy/k8s/platform/00-namespaces.yaml, which a release applies before any store. */
export const TENANT_PRIORITY_CLASS = 'jeffi-tenant'

/** Telemetry settings, copied into the namespace by tenant-compute.ts; absent changes nothing. */
export const TELEMETRY_CONFIG = 'jeffi-telemetry'
// Goes first in envFrom: a later source, and env set on the container, win over it.
export const TELEMETRY_ENV_FROM = { configMapRef: { name: TELEMETRY_CONFIG, optional: true } }

const seccompProfile = { type: 'RuntimeDefault' }
export const podSecurity = (uid: number, gid = uid) => ({ runAsNonRoot: true, runAsUser: uid, runAsGroup: gid, fsGroup: gid, seccompProfile })
export const CONTAINER_SECURITY = { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } }
// redis:7-alpine's own user: as it, the entrypoint skips the chown that would need root.
export const REDIS_SECURITY = podSecurity(999, 1000)
// pgvector starts as root and hands over to postgres itself, so it keeps its user and capabilities.
export const DB_POD_SECURITY = { seccompProfile }
export const DB_CONTAINER_SECURITY = { allowPrivilegeEscalation: false }

// A read-only root filesystem (TENANT_READONLY_ROOTFS): the pod writes only to what is mounted for it. Off, nothing
// here changes the render. A Next app also needs its cache folder (resized images, which Next keeps under 256 MB,
// and cached fetches).
const READ_ONLY_SECURITY = { ...CONTAINER_SECURITY, readOnlyRootFilesystem: true }

export function appFiles(readOnly?: boolean, nextApp?: string) {
  const cache = readOnly && nextApp ? [nextApp] : []
  return {
    securityContext: readOnly ? READ_ONLY_SECURITY : CONTAINER_SECURITY,
    env: readOnly ? [{ name: 'HOME', value: '/tmp' }] : [],
    mounts: cache.map(app => ({ name: 'next-cache', mountPath: `/app/${app}/.next/cache` })),
    volumes: cache.map(() => ({ name: 'next-cache', emptyDir: { sizeLimit: '512Mi' } })),
  }
}

// Redis keeps nothing on disk here; /data, its working folder, stays writable all the same.
export const redisFiles = (readOnly?: boolean) =>
  readOnly
    ? {
        container: { securityContext: READ_ONLY_SECURITY, volumeMounts: [{ name: 'data', mountPath: '/data' }] },
        pod: { volumes: [{ name: 'data', emptyDir: { sizeLimit: '64Mi' } }] },
      }
    : { container: { securityContext: CONTAINER_SECURITY }, pod: {} }

// The storefront, and services with spare copies, surge a pod on a rollout; a single-copy back-office service
// restarts in place (validate.ts counts the same), so small servers need no room for it. No copy is taken down
// first, except where the autoscaler can fill the servers past what the surge pod was counted in.
export const rollout = (k: ServiceName, s: ServiceSpec) =>
  surges(k, s)
    ? { type: 'RollingUpdate', rollingUpdate: { maxUnavailable: s.replicas > 1 && s.maxReplicas > s.replicas ? 1 : 0, maxSurge: 1 } }
    : { type: 'RollingUpdate', rollingUpdate: { maxUnavailable: 1, maxSurge: 0 } }

// A PDB once a service runs two copies, and an HPA when it may grow past its copies. The memory target is an
// average per pod near its limit: a share of the request would already be exceeded at idle.
export function scaling(ns: string, name: string, match: Record<string, string>, svc: ServiceSpec, memLimitMib: number): K8sObject[] {
  const out: K8sObject[] = []
  if (svc.replicas > 1) {
    out.push({
      apiVersion: 'policy/v1',
      kind: 'PodDisruptionBudget',
      metadata: { name, namespace: ns },
      spec: { minAvailable: 1, selector: { matchLabels: match } },
    })
  }
  if (svc.maxReplicas > svc.replicas) {
    out.push({
      apiVersion: 'autoscaling/v2',
      kind: 'HorizontalPodAutoscaler',
      metadata: { name, namespace: ns },
      spec: {
        scaleTargetRef: { apiVersion: 'apps/v1', kind: 'Deployment', name },
        minReplicas: svc.replicas,
        maxReplicas: svc.maxReplicas,
        metrics: [
          { type: 'Resource', resource: { name: 'cpu', target: { type: 'Utilization', averageUtilization: 70 } } },
          { type: 'Resource', resource: { name: 'memory', target: { type: 'AverageValue', averageValue: `${Math.round(memLimitMib * 0.85)}Mi` } } },
        ],
        behavior: { scaleDown: { stabilizationWindowSeconds: 300, policies: [{ type: 'Pods', value: 1, periodSeconds: 120 }] } },
      },
    })
  }
  return out
}
