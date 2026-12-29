// Outreach voice and India SMS DLT settings: shapes, defaults and validation, shared by the admin UI,
// the provider policy (PUT validation) and lib/providers/voice-config.ts. Non-secret only.

export const VOICE_PROVIDERS = ['exotel', 'twilio_test'] as const
export type VoiceProviderName = (typeof VOICE_PROVIDERS)[number]

export const VOICE_LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'mr', 'bn', 'gu'] as const
export type VoiceLang = (typeof VOICE_LANGS)[number]

/** Exotel API hosts: Mumbai (India accounts) and Singapore. A fixed list, so a test call never goes elsewhere. */
export const EXOTEL_SUBDOMAINS = ['api.in.exotel.com', 'api.exotel.com'] as const
export type ExotelSubdomain = (typeof EXOTEL_SUBDOMAINS)[number]

/** Speech engines for a call's STT and TTS, each chosen separately. The other one is the fallback when it can't start. */
export const SPEECH_ENGINES = ['sarvam', 'azure'] as const
export type SpeechEngine = (typeof SPEECH_ENGINES)[number]

/** Azure AI Speech regions voice-service may call (Central India is where the Speech resource lives). */
export const AZURE_SPEECH_REGIONS = ['centralindia', 'southindia', 'westindia', 'southeastasia', 'eastasia', 'uaenorth'] as const
export const DEFAULT_AZURE_SPEECH_REGION = 'centralindia'

export const SARVAM_STT_MODELS = ['saaras:v4', 'saaras:v3'] as const
/** What the settings offer. bulbul:v2 is retired: a saved one still loads, and voice-service speaks it with v3. */
export const SARVAM_TTS_MODELS = ['bulbul:v4-flash', 'bulbul:v3'] as const

/** The Haiku ID the AI gateway uses (ai-gateway-service/gateway/src/config.ts). */
export const DEFAULT_VOICE_LLM = 'claude-haiku-5-5'
/**
 * Each Bulbul model's speakers for a conversation (voice-service/src/voice_service/speech.py keeps the same). A v4 speaker
 * speaks one language, which its name says, and the voice decides the model. v4 has nobody for Malayalam.
 */
export const SARVAM_VOICES: Record<(typeof SARVAM_TTS_MODELS)[number], Record<VoiceLang, string>> = {
  'bulbul:v4-flash': {
    en: 'ishita_en_customer',
    hi: 'ritu_hi_customer_warm',
    ta: 'nila_ta_customer',
    te: 'kavitha_te_conversation',
    kn: 'chaitra_kn_conversation',
    ml: 'simran',
    mr: 'ishita_mr_conversational',
    bn: 'roopa_bn_conversational',
    gu: 'pooja_gu_customer',
  },
  'bulbul:v3': { en: 'priya', hi: 'priya', ta: 'kavya', te: 'shreya', kn: 'roopa', ml: 'simran', mr: 'ritu', bn: 'ishita', gu: 'neha' },
}
export const DEFAULT_SARVAM_VOICES = SARVAM_VOICES['bulbul:v4-flash']

/** The defaults until December 2026. The form saves every value it shows, so nobody chose this set: it reads as unset. */
const OLD_SARVAM: VoiceSettings['sarvam'] = {
  sttModel: 'saaras:v3',
  ttsModel: 'bulbul:v3',
  voices: { en: 'ishita', hi: 'priya', ta: 'ishita', te: 'neha', kn: 'neha', ml: 'pooja', mr: 'priya', bn: 'roopa', gu: 'priya' },
}
const neverChosen = (s: StoredVoiceConfig['sarvam']) =>
  s?.sttModel === OLD_SARVAM.sttModel && s.ttsModel === OLD_SARVAM.ttsModel && VOICE_LANGS.every(l => s.voices?.[l] === OLD_SARVAM.voices[l])

/** Azure neural voices per language (voice-service/src/voice_service/speech.py keeps the same defaults). */
export const DEFAULT_AZURE_VOICES: Record<VoiceLang, string> = {
  en: 'en-IN-NeerjaNeural',
  hi: 'hi-IN-SwaraNeural',
  ta: 'ta-IN-PallaviNeural',
  te: 'te-IN-ShrutiNeural',
  kn: 'kn-IN-SapnaNeural',
  ml: 'ml-IN-SobhanaNeural',
  mr: 'mr-IN-AarohiNeural',
  bn: 'bn-IN-TanishaaNeural',
  gu: 'gu-IN-DhwaniNeural',
}

export const MAX_TEST_NUMBERS = 20
export const MAX_SENDER_IDS = 20
/** Exotel's telemarketer ID on DLT, for the PE–TM chain behind its 140-series calls. */
export const EXOTEL_TM_ID = '1002641844184516305'

export interface VoiceSettings {
  exotel: { accountSid: string; subdomain: ExotelSubdomain; callerId: string; appId: string }
  twilioTest: { from: string }
  testNumbers: string[]
  sarvam: { sttModel: string; ttsModel: string; voices: Record<VoiceLang, string> }
  speech: { sttProvider: SpeechEngine; ttsProvider: SpeechEngine }
  azureSpeech: { region: string; voices: Record<VoiceLang, string> }
  llmModel: string
}

/** What voice_config stores: any subset of VoiceSettings, unset fields fall back to the defaults. */
export interface StoredVoiceConfig {
  exotel?: Partial<VoiceSettings['exotel']>
  twilioTest?: Partial<VoiceSettings['twilioTest']>
  testNumbers?: string[]
  sarvam?: { sttModel?: string; ttsModel?: string; voices?: Partial<Record<VoiceLang, string>> }
  speech?: Partial<VoiceSettings['speech']>
  azureSpeech?: { region?: string; voices?: Partial<Record<VoiceLang, string>> }
  llmModel?: string
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  exotel: { accountSid: '', subdomain: 'api.in.exotel.com', callerId: '', appId: '' },
  twilioTest: { from: '' },
  testNumbers: [],
  sarvam: { sttModel: SARVAM_STT_MODELS[0], ttsModel: SARVAM_TTS_MODELS[0], voices: { ...DEFAULT_SARVAM_VOICES } },
  speech: { sttProvider: 'sarvam', ttsProvider: 'sarvam' },
  azureSpeech: { region: DEFAULT_AZURE_SPEECH_REGION, voices: { ...DEFAULT_AZURE_VOICES } },
  llmModel: DEFAULT_VOICE_LLM,
}

const E164 = /^\+[1-9]\d{7,14}$/
const ID = /^[A-Za-z0-9_-]{1,64}$/
const CALLER = /^\+?\d{8,15}$/
const MODEL = /^[a-z0-9-]+:[a-z0-9.-]+$/i
const LLM = /^[A-Za-z0-9][A-Za-z0-9.:@_-]{2,99}$/
const SPEAKER = /^[a-z][a-z0-9_-]{0,39}$/
const DLT_ENTITY = /^\d{10,30}$/
const AZURE_VOICE = /^[a-z]{2,3}-[A-Z]{2,4}-[A-Za-z0-9:_-]+Neural$/
const SENDER = /^[A-Z0-9]{6}$/

const compact = (s: string) => s.replace(/[\s()-]/g, '')
export const isE164 = (v: unknown): v is string => typeof v === 'string' && E164.test(compact(v))

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

type Check = (s: string) => string | null
const re = (r: RegExp): Check => s => (r.test(s) ? s : null)
const oneOf = (list: readonly string[]): Check => s => (list.includes(s) ? s : null)

/** Copies the string fields of `src` that pass; '' or absent is skipped, anything else invalid fails the lot. */
function fields(src: unknown, checks: Record<string, Check>, out: Record<string, string>, pre: (s: string) => string = s => s.trim()): boolean {
  if (src === undefined || src === null) return true
  if (!isObj(src)) return false
  for (const [k, check] of Object.entries(checks)) {
    const v = src[k]
    if (v === undefined || v === null || v === '') continue
    if (typeof v !== 'string') return false
    const s = pre(v)
    if (!s) continue
    const ok = check(s)
    if (ok === null) return false
    out[k] = ok
  }
  return true
}

export function normalizeTestNumbers(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null
  const out: string[] = []
  for (const n of v) {
    if (!isE164(n)) return null
    const c = compact(n)
    if (!out.includes(c)) out.push(c)
  }
  return out.length > MAX_TEST_NUMBERS ? null : out
}

/** Validates voice_config; null when anything given is invalid. Unknown fields are dropped. */
export function normalizeVoiceConfig(v: unknown): StoredVoiceConfig | null {
  if (!isObj(v)) return null
  const out: StoredVoiceConfig = {}

  const exotel: Record<string, string> = {}
  if (!fields(v.exotel, { accountSid: re(ID), subdomain: oneOf(EXOTEL_SUBDOMAINS), appId: re(ID) }, exotel)) return null
  const caller: Record<string, string> = {}
  if (!fields(v.exotel, { callerId: re(CALLER) }, caller, s => compact(s))) return null
  if (Object.keys(exotel).length || caller.callerId) out.exotel = { ...exotel, ...caller }

  const twilio: Record<string, string> = {}
  if (!fields(v.twilioTest, { from: s => (E164.test(s) ? s : null) }, twilio, s => compact(s))) return null
  if (twilio.from) out.twilioTest = { from: twilio.from }

  if (v.testNumbers !== undefined) {
    const nums = normalizeTestNumbers(v.testNumbers)
    if (!nums) return null
    out.testNumbers = nums
  }

  if (v.sarvam !== undefined) {
    if (!isObj(v.sarvam)) return null
    const models: Record<string, string> = {}
    if (!fields(v.sarvam, { sttModel: re(MODEL), ttsModel: re(MODEL) }, models)) return null
    const voices: Record<string, string> = {}
    if (v.sarvam.voices !== undefined) {
      if (!isObj(v.sarvam.voices)) return null
      const checks = Object.fromEntries(VOICE_LANGS.map(l => [l, re(SPEAKER)]))
      if (!fields(v.sarvam.voices, checks, voices, s => s.trim().toLowerCase())) return null
    }
    const sarvam: StoredVoiceConfig['sarvam'] = { ...models }
    if (Object.keys(voices).length) sarvam.voices = voices
    if (Object.keys(sarvam).length) out.sarvam = sarvam
  }

  if (v.speech !== undefined) {
    const speech: Record<string, string> = {}
    if (!fields(v.speech, { sttProvider: oneOf(SPEECH_ENGINES), ttsProvider: oneOf(SPEECH_ENGINES) }, speech)) return null
    if (Object.keys(speech).length) out.speech = speech as StoredVoiceConfig['speech']
  }

  if (v.azureSpeech !== undefined) {
    if (!isObj(v.azureSpeech)) return null
    const region: Record<string, string> = {}
    if (!fields(v.azureSpeech, { region: oneOf(AZURE_SPEECH_REGIONS) }, region, s => s.trim().toLowerCase())) return null
    const voices: Record<string, string> = {}
    if (v.azureSpeech.voices !== undefined) {
      if (!isObj(v.azureSpeech.voices)) return null
      if (!fields(v.azureSpeech.voices, Object.fromEntries(VOICE_LANGS.map(l => [l, re(AZURE_VOICE)])), voices)) return null
    }
    const azure: StoredVoiceConfig['azureSpeech'] = { ...region }
    if (Object.keys(voices).length) azure.voices = voices
    if (Object.keys(azure).length) out.azureSpeech = azure
  }

  const llm: Record<string, string> = {}
  if (!fields({ llmModel: v.llmModel }, { llmModel: re(LLM) }, llm)) return null
  if (llm.llmModel) out.llmModel = llm.llmModel
  return out
}

/** Stored voice_config over the defaults; an invalid stored value counts as unset. */
export function mergeVoiceSettings(stored: unknown): VoiceSettings {
  const s = (stored === undefined || stored === null ? {} : normalizeVoiceConfig(stored)) ?? {}
  const d = DEFAULT_VOICE_SETTINGS
  const sarvam = neverChosen(s.sarvam) ? undefined : s.sarvam
  return {
    exotel: { ...d.exotel, ...s.exotel } as VoiceSettings['exotel'],
    twilioTest: { ...d.twilioTest, ...s.twilioTest },
    testNumbers: s.testNumbers ?? [],
    sarvam: {
      sttModel: sarvam?.sttModel ?? d.sarvam.sttModel,
      ttsModel: sarvam?.ttsModel ?? d.sarvam.ttsModel,
      voices: { ...d.sarvam.voices, ...sarvam?.voices },
    },
    speech: { ...d.speech, ...s.speech },
    azureSpeech: {
      region: s.azureSpeech?.region ?? d.azureSpeech.region,
      voices: { ...d.azureSpeech.voices, ...s.azureSpeech?.voices },
    },
    llmModel: s.llmModel ?? d.llmModel,
  }
}

export function normalizeDltEntityId(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return DLT_ENTITY.test(s) ? s : null
}

export function normalizeSenderId(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toUpperCase()
  return SENDER.test(s) ? s : null
}

/** DLT headers: 6 letters or digits, upper-cased and de-duplicated, at most MAX_SENDER_IDS. */
export function normalizeSenderIds(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null
  const out: string[] = []
  for (const x of v) {
    const s = normalizeSenderId(x)
    if (!s) return null
    if (!out.includes(s)) out.push(s)
  }
  return out.length > MAX_SENDER_IDS ? null : out
}
