import { describe, it, expect } from 'vitest'
import { nodeSpec, visibleFields } from '@controller/lib/outreach/workflows/node-manifest'
import { voiceEngineOf } from '@controller/lib/outreach/workflows/node-manifest/voice'
import { withDefaults } from '@controller/lib/outreach/workflows/graph'

const keys = (type: string, config: Record<string, unknown>) => visibleFields(nodeSpec(type)!, config).map(f => f.key)
const ENGINE = ['voiceEngine', 'liveModel', 'liveVoice']

describe('the voice engine fields', () => {
  it.each([['phone_call', 'place'], ['call_flow', 'answer']])('%s %s offers the engine, and the live model and voice only for Gemini Live', (type, operation) => {
    const spec = nodeSpec(type)!
    const engine = spec.fields.find(f => f.key === 'voiceEngine')!
    expect(engine.kind).toBe('select')
    expect(engine.default).toBe('pipeline')
    expect(engine.options?.map(o => o.value)).toEqual(['pipeline', 'gemini_live'])
    const model = spec.fields.find(f => f.key === 'liveModel')!
    expect(model).toMatchObject({ kind: 'select', loadOptions: 'live_models', dependsOn: ['voiceEngine'] })
    expect(model.displayOptions).toEqual({ show: { operation: [operation], voiceEngine: ['gemini_live'] } })
    expect(spec.fields.find(f => f.key === 'liveVoice')!.displayOptions).toEqual({ show: { operation: [operation], voiceEngine: ['gemini_live'] } })

    const shown = keys(type, { operation })
    expect(shown).toContain('voiceEngine')
    expect(shown).not.toContain('liveModel')
    expect(shown).not.toContain('liveVoice')
    expect(keys(type, { operation, voiceEngine: 'gemini_live' })).toEqual(expect.arrayContaining(ENGINE))
    expect(withDefaults(type, { operation }).voiceEngine).toBe('pipeline')
  })

  it('hides them under the other operations', () => {
    for (const operation of ['end', 'switch_language']) for (const k of ENGINE) expect(keys('phone_call', { operation, voiceEngine: 'gemini_live' })).not.toContain(k)
    for (const operation of ['last', 'wait_event', 'callback', 'raise_event']) for (const k of ENGINE) expect(keys('call_flow', { operation, voiceEngine: 'gemini_live' })).not.toContain(k)
    expect(withDefaults('phone_call', { operation: 'end' })).not.toHaveProperty('voiceEngine')
  })
})

describe('voiceEngineOf', () => {
  it('is null for the pipeline and for no choice', () => {
    expect(voiceEngineOf({})).toBeNull()
    expect(voiceEngineOf({ voiceEngine: 'pipeline', liveModel: 'google:gemini-live-1' })).toBeNull()
    expect(voiceEngineOf({ voiceEngine: 'other' })).toBeNull()
  })

  it('splits the model at the first colon and keeps the voice', () => {
    expect(voiceEngineOf({ voiceEngine: 'gemini_live', liveModel: ' google:gemini-live-1 ', liveVoice: ' Kore ' })).toEqual({ kind: 'gemini_live', provider: 'google', model: 'gemini-live-1', voice: 'Kore' })
    expect(voiceEngineOf({ voiceEngine: 'gemini_live', liveModel: 'google:models/x:output' })).toEqual({ kind: 'gemini_live', provider: 'google', model: 'models/x:output' })
  })

  it('without a model or voice is the engine alone: voice-service picks its default', () => {
    expect(voiceEngineOf({ voiceEngine: 'gemini_live' })).toEqual({ kind: 'gemini_live' })
    expect(voiceEngineOf({ voiceEngine: 'gemini_live', liveModel: '', liveVoice: '' })).toEqual({ kind: 'gemini_live' })
  })

  it('drops a model or voice that does not parse, keeping the engine', () => {
    for (const liveModel of ['gemini-live-1', ':gemini-live-1', 'google:', 'Google Cloud:x', 'google:bad model', 42, { provider: 'google' }]) {
      expect(voiceEngineOf({ voiceEngine: 'gemini_live', liveModel }), String(liveModel)).toEqual({ kind: 'gemini_live' })
    }
    expect(voiceEngineOf({ voiceEngine: 'gemini_live', liveVoice: '<script>' })).toEqual({ kind: 'gemini_live' })
    expect(voiceEngineOf({ voiceEngine: 'gemini_live', liveVoice: 'x'.repeat(80) })).toEqual({ kind: 'gemini_live' })
  })
})
