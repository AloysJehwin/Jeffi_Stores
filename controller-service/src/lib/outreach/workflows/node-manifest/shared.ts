import type { FieldSpec } from './types'

export const saveAs = (help: string): FieldSpec => ({ key: 'name', label: 'Save as', kind: 'text', help })

export const casePorts = (key: string, extra: string) => (config: Record<string, unknown>) => {
  const cases = Array.isArray(config[key]) ? (config[key] as unknown[]).filter((v): v is string => typeof v === 'string' && v.trim() !== '').map(v => v.trim()) : []
  return [...new Set(cases), extra]
}
