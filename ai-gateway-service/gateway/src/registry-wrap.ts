// Custom providers (registry) as the routers' provider shapes. Wrapped per call: the registry changes at runtime.

import type { MediaProvider, SttProvider, TtsProvider } from './providers/types'
import { registry, type ProviderRegistry } from './registry'

export function customImageProviders(reg: ProviderRegistry = registry): Record<string, MediaProvider> {
  return Object.fromEntries(reg.customFor('image').map(cp => [cp.slug, {
    name: cp.slug,
    configured: () => cp.configured(),
    generateImage: req => cp.generateImage!({ ...req, model: reg.pickModel(cp.slug, 'image', req.model)! }),
  } as MediaProvider]))
}

export function customSttProviders(reg: ProviderRegistry = registry): Record<string, SttProvider> {
  return Object.fromEntries(reg.customFor('stt').map(cp => [cp.slug, {
    name: cp.slug,
    transcribeConfigured: () => cp.configured(),
    transcribe: req => cp.transcribe!({ ...req, model: reg.pickModel(cp.slug, 'stt', req.model)! }),
  } as SttProvider]))
}

export function customTtsProviders(reg: ProviderRegistry = registry): Record<string, TtsProvider> {
  return Object.fromEntries(reg.customFor('tts').map(cp => [cp.slug, {
    name: cp.slug,
    speakConfigured: () => cp.configured(),
    speak: req => cp.speak!({ ...req, model: reg.pickModel(cp.slug, 'tts', req.model)! }),
  } as TtsProvider]))
}
