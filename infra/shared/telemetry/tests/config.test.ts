import { describe, it, expect } from 'vitest'
import { nodeServiceName, telemetryConfig } from '../src/config'

const config = (env: Record<string, string>) => telemetryConfig(env, { serviceName: 'svc' })

describe('telemetryConfig', () => {
  it('is off without an OTLP endpoint, and when the SDK is disabled', () => {
    expect(config({}).enabled).toBe(false)
    expect(config({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://c:8080', OTEL_SDK_DISABLED: 'true' }).enabled).toBe(false)
  })

  it('derives signal urls from the base endpoint', () => {
    const c = config({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://c:8080/' })
    expect([c.tracesUrl, c.metricsUrl]).toEqual(['http://c:8080/v1/traces', 'http://c:8080/v1/metrics'])
  })

  it('keeps a traces-only deployment traces-only', () => {
    const c = config({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://c:8080/v1/traces' })
    expect(c).toMatchObject({ enabled: true, tracesUrl: 'http://c:8080/v1/traces', metricsUrl: null })
  })

  it('samples a tenth by default and follows the standard sampler env', () => {
    expect(config({}).sampleRatio).toBe(0.1)
    expect(config({ OTEL_TRACES_SAMPLER_ARG: '0.5' }).sampleRatio).toBe(0.5)
    expect(config({ OTEL_TRACES_SAMPLER_ARG: '7' }).sampleRatio).toBe(0.1)
    expect(config({ OTEL_TRACES_SAMPLER: 'always_on' })).toMatchObject({ sampleRatio: 1, parentBased: false })
    expect(config({ OTEL_TRACES_SAMPLER: 'parentbased_always_off' })).toMatchObject({ sampleRatio: 0, parentBased: true })
  })

  it('builds the resource, naming the store on a tenant pod', () => {
    const c = config({
      OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment=production,team=a%20b',
      OTEL_SERVICE_NAME: 'named',
      SERVICE_TENANT_SLUG: 'acme',
      NODE_ENV: 'test',
    })
    expect(c.resource).toMatchObject({
      'service.name': 'named',
      'deployment.environment': 'production',
      'jeffi.tenant': 'acme',
      team: 'a b',
    })
  })

  it('names a Node service after its deployment', () => {
    expect(nodeServiceName('/app/public-api-service/src/server.ts')).toBe('jeffi-stores-public-api-service')
    expect(nodeServiceName(undefined)).toBe('jeffi-service')
  })
})
