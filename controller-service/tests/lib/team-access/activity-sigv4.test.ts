import { describe, it, expect } from 'vitest'
import { signV4 } from '@controller/lib/team-access/activity/sigv4'

const credentials = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' }
const date = new Date('2015-08-30T12:36:00Z')

describe('signV4', () => {
  it('matches the AWS test-suite vector get-vanilla', () => {
    const h = signV4({ method: 'GET', url: 'https://example.amazonaws.com/', region: 'us-east-1', service: 'service', credentials, date })
    expect(h['x-amz-date']).toBe('20150830T123600Z')
    expect(h.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31'
    )
    expect(h.host).toBeUndefined()
  })

  it('signs extra headers and the session token, and changes with the body', () => {
    const base = { method: 'POST', url: 'https://cloudtrail.us-east-1.amazonaws.com/', headers: { 'Content-Type': 'application/x-amz-json-1.1' }, region: 'us-east-1', service: 'cloudtrail', credentials: { ...credentials, sessionToken: 'tok' }, date }
    const a = signV4({ ...base, body: '{}' })
    const b = signV4({ ...base, body: '{"a":1}' })
    expect(a['x-amz-security-token']).toBe('tok')
    expect(a.authorization).toContain('SignedHeaders=content-type;host;x-amz-date;x-amz-security-token')
    expect(a.authorization).not.toBe(b.authorization)
  })
})
