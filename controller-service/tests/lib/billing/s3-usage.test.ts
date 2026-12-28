import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), send: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: m.query }) }))
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class { send = m.send },
  ListObjectsV2Command: class { constructor(readonly input: { Bucket: string; ContinuationToken?: string }) {} },
}))

import { updateAllTenantS3Usage } from '@controller/lib/billing/s3-usage'

const stores = (...buckets: string[]) => ({ rows: buckets.map(b => ({ tenant_id: `t-${b}`, s3_bucket: b })) })
const named = (name: string, message: string) => Object.assign(new Error(message), { name })

describe('updateAllTenantS3Usage', () => {
  beforeEach(() => vi.clearAllMocks())

  it("adds up every page of a bucket, without the sizes the shop keeps of the store's pictures", async () => {
    m.query.mockResolvedValueOnce(stores('a')).mockResolvedValue({ rows: [] })
    m.send.mockResolvedValueOnce({ Contents: [{ Key: 'products/a.jpg', Size: 5 }, {}, { Key: '_pic/v1/x/w64q70.webp', Size: 900 }], IsTruncated: true, NextContinuationToken: 'n' }).mockResolvedValueOnce({ Contents: [{ Size: 7 }] })
    expect(await updateAllTenantS3Usage()).toEqual({ scanned: 1, missing: 0, failed: 0 })
    expect(m.query.mock.calls[1][1]).toEqual([12, 't-a'])
  })

  it('tells a bucket that was never created from one it may not read, and says why', async () => {
    m.query.mockResolvedValueOnce(stores('a', 'b', 'c', 'd')).mockResolvedValue({ rows: [] })
    m.send.mockImplementation(async (cmd: any) => {
      if (cmd.input.Bucket === 'a') throw named('NoSuchBucket', 'The specified bucket does not exist')
      if (cmd.input.Bucket !== 'd') throw named('AccessDenied', 'Access Denied')
      return { Contents: [] }
    })
    expect(await updateAllTenantS3Usage()).toEqual({ scanned: 1, missing: 1, failed: 2, error: 'b: Access Denied' })
  })
})
