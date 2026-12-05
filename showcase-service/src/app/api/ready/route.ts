import { NextResponse } from 'next/server'
import { pingPool, pingRedis, probe, readiness } from '@jeffi/tenancy/src/probes'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import lazyRedis from '@/lib/shared/redis'

export const dynamic = 'force-dynamic'

// Ready when the control plane, where the sites live, answers. Redis only rate-limits the lead form.
const db = probe('db', () => pingPool(controlPlanePool()))
const redis = probe('redis', () => pingRedis(lazyRedis))

export async function GET() {
  const r = await readiness({ db, redis })
  return NextResponse.json(r.body, { status: r.status })
}
