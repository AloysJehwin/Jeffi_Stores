import { NextResponse } from 'next/server'
import { pingRedis, probe, readiness } from '@jeffi/tenancy/src/probes'
import { pingDb, pingStoreDb } from '@/lib/shared/db'
import lazyRedis from '@/lib/shared/redis'

/**
 * Readiness probe: can this instance serve requests right now? 503 while it drains or when a database doesn't
 * answer, so traffic never reaches a pod that can't reach its database. Redis is reported (see probes.ts).
 * A pool with every connection in use counts as answering: a busy pod stays in service.
 */
const pinnedStore = () => process.env.SERVICE_TENANT_SLUG || process.env.TENANT_DB_SLUG
const db = probe('db', () => pingDb())
const storeDb = probe('storeDb', () => pingStoreDb(pinnedStore()!))
const redis = probe('redis', () => pingRedis(lazyRedis))

export async function GET() {
  // A pod pinned to one store serves from that store's own database: it must answer too.
  const r = await readiness({ db, ...(pinnedStore() ? { storeDb } : {}), redis })
  return NextResponse.json(r.body, { status: r.status })
}
