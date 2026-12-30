import { anthropicCompatibleProvider } from './anthropic-compatible'
import { geminiProvider } from './gemini'
import { openAiCompatibleProvider } from './openai-compatible'
import type { CustomProvider, RegistryProviderDef } from './types'

export * from './types'

/** The adapter for a registry row; the row was validated by the registry. */
export function createCustomProvider(def: RegistryProviderDef, env: NodeJS.ProcessEnv = process.env): CustomProvider {
  if (def.adapter === 'anthropic') return anthropicCompatibleProvider(def, env)
  if (def.adapter === 'gemini') return geminiProvider(def, env)
  return openAiCompatibleProvider(def, env)
}
