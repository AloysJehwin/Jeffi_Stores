import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createHash, createSign, generateKeyPairSync } from 'crypto'
import { clearTokenCache } from '@/lib/marketplace/http'
import { EbayAuthEndedError, decodeEbayCode, ebayConsentUrl, ebayKeys, ebayUserToken, exchangeEbayCode, missingKeys, refreshState } from '@/lib/marketplace/ebay/auth'
import {
  buyerRef,
  challengeResponse,
  clearPublicKeys,
  deletionRequest,
  isVerificationToken,
  newVerificationToken,
  parseNotice,
  parseSignatureHeader,
  publicKeyFor,
  verifyEbaySignature,
} from '@/lib/marketplace/ebay/notifications'
import { connectedFields, fakeEbay, withTokens } from './fake-ebay'

beforeEach(() => {
  clearTokenCache()
  clearPublicKeys()
})
afterEach(() => vi.unstubAllGlobals())

describe('eBay connect', () => {
  it('opens consent with the store\'s own app and RuName and every scope', () => {
    const url = new URL(ebayConsentUrl('production', ebayKeys(connectedFields()), 'st-1'))
    expect(url.origin).toBe('https://auth.ebay.com')
    expect(url.searchParams.get('client_id')).toBe('Store-App-PRD-1234')
    expect(url.searchParams.get('redirect_uri')).toBe('Store-Store-App-PRD-abcd')
    expect(url.searchParams.get('scope')).toContain('https://api.ebay.com/oauth/api_scope/sell.inventory')
    expect(url.searchParams.get('scope')).toContain('sell.finances')
    expect(url.searchParams.get('state')).toBe('st-1')
    expect(new URL(ebayConsentUrl('sandbox', ebayKeys(connectedFields()), 's')).origin).toBe('https://auth.sandbox.ebay.com')
  })

  it('says in words which key is missing', () => {
    expect(missingKeys(ebayKeys({ client_id: 'x' }))).toBe('Fill in Cert ID (client secret), RuName from your eBay developer account first.')
    expect(missingKeys(ebayKeys(connectedFields()))).toBeNull()
  })

  it('turns the consent code into a refresh token that ends in about 18 months', async () => {
    const fake = withTokens(fakeEbay())
    const now = Date.parse('2026-12-26T00:00:00Z')
    const grant = await exchangeEbayCode('production', ebayKeys(connectedFields()), 'v%5E1.1%23code', now)
    expect(grant.refreshToken).toBe('v^1.1#refresh')
    expect(grant.refreshExpiresAt).toBe(new Date(now + 47304000 * 1000).toISOString())
    const call = fake.callsTo('POST', '/identity/v1/oauth2/token')[0]
    expect(call.url.origin).toBe('https://api.ebay.com')
    expect(call.body).toEqual({ grant_type: 'authorization_code', code: 'v^1.1#code', redirect_uri: 'Store-Store-App-PRD-abcd' })
    expect(call.headers.authorization).toBe(`Basic ${Buffer.from('Store-App-PRD-1234:PRD-secret').toString('base64')}`)
    expect(decodeEbayCode('plain')).toBe('plain')
  })

  it('refreshes the access token from the stored refresh token', async () => {
    withTokens(fakeEbay())
    expect(await ebayUserToken('production', connectedFields())).toBe('v^1.1#user-access-2')
  })

  it('reports an ended or withdrawn connection in words', async () => {
    withTokens(fakeEbay(), { refreshEnded: true })
    await expect(ebayUserToken('production', connectedFields())).rejects.toBeInstanceOf(EbayAuthEndedError)
    await expect(ebayUserToken('production', connectedFields())).rejects.toThrow(/Press Connect in the eBay settings/)
    await expect(ebayUserToken('production', connectedFields({ refresh_token_expires_at: '2020-01-01T00:00:00Z' }))).rejects.toBeInstanceOf(EbayAuthEndedError)
    await expect(ebayUserToken('production', { client_id: 'x' })).rejects.toThrow(/not connected yet/)
  })

  it('reminds 30 days before the refresh token ends', () => {
    const now = Date.parse('2028-05-10T00:00:00Z')
    expect(refreshState(connectedFields(), now)).toMatchObject({ daysLeft: 22, remind: true, expired: false })
    expect(refreshState(connectedFields(), Date.parse('2027-05-10T00:00:00Z')).remind).toBe(false)
  })
})

describe('eBay account deletion address', () => {
  it('answers the challenge with SHA-256 of code, token and address', () => {
    const token = 'abcdefghijklmnopqrstuvwxyz012345_-AB'
    const endpoint = 'https://shop.example.com/api/webhooks/marketplaces/ebay?store=7'
    const want = createHash('sha256').update('c0de' + token + endpoint).digest('hex')
    expect(challengeResponse('c0de', token, endpoint)).toBe(want)
    expect(isVerificationToken(token)).toBe(true)
    expect(isVerificationToken(newVerificationToken())).toBe(true)
    expect(isVerificationToken('short')).toBe(false)
  })

  it('checks the signature of a notice and finds whom to forget', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const oneLine = publicKey.export({ type: 'spki', format: 'pem' }).toString().replace(/\n/g, '')
    const body = JSON.stringify({
      metadata: { topic: 'MARKETPLACE_ACCOUNT_DELETION', schemaVersion: '1.0', deprecated: false },
      notification: { notificationId: 'n-1', eventDate: '2026-12-26T10:00:00.000Z', publishDate: '2026-12-26T10:00:01.000Z', publishAttemptCount: 1, data: { username: 'buyer_one', userId: 'u-1', eiasToken: 'eias-1' } },
    })
    const signature = createSign('sha1').update(body).sign(privateKey, 'base64')
    const header = Buffer.from(JSON.stringify({ alg: 'ecdsa', kid: 'k-1', signature, digest: 'SHA1' })).toString('base64')
    const parsed = parseSignatureHeader(header)!
    expect(parsed.kid).toBe('k-1')
    const fetchKey = vi.fn(async () => oneLine)
    const key = await publicKeyFor('k-1', fetchKey)
    await publicKeyFor('k-1', fetchKey)
    expect(fetchKey).toHaveBeenCalledTimes(1)
    expect(verifyEbaySignature(body, parsed, key)).toBe(true)
    expect(verifyEbaySignature(body.replace('buyer_one', 'buyer_two'), parsed, key)).toBe(false)
    expect(parseSignatureHeader('not-json')).toBeNull()
    const del = deletionRequest(parseNotice(JSON.parse(body))!)
    expect(del).toEqual({ username: 'buyer_one', userId: 'u-1', eiasToken: 'eias-1' })
    expect(buyerRef('Buyer_One')).toBe(buyerRef('buyer_one'))
    expect(buyerRef('buyer_one')).not.toContain('buyer')
  })
})
