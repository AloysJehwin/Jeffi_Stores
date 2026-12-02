// A test run's data in the test-run form, read the way the engine's startTestRun reads it (runs.ts): requiredRunInputs
// gives bare paths with a `source` — 'contact' → contact[path], 'trigger' → triggerData[path], 'agent' → triggerData
// (startTestRun also accepts it on the contact). `phone`, `contact.<key>` and `trigger.data.<key>` still work.

export interface RunInputField {
  path: string
  label: string
  required: boolean
  source?: string
}

export interface TestRunData {
  phone?: string
  contact?: Record<string, unknown>
  triggerData?: Record<string, unknown>
}

const blank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && !v.trim())

const where = (path: string, source?: string): { box: 'phone' | 'contact' | 'triggerData'; key: string } => {
  if (path === 'phone') return { box: 'phone', key: 'phone' }
  if (path.startsWith('trigger.data.')) return { box: 'triggerData', key: path.slice('trigger.data.'.length) }
  if (path.startsWith('contact.')) return { box: 'contact', key: path.slice('contact.'.length) }
  return { box: source === 'trigger' || source === 'agent' ? 'triggerData' : 'contact', key: path }
}

export function testValue(t: TestRunData, path: string, source?: string): unknown {
  const w = where(path, source)
  if (w.box === 'phone') return t.phone
  if (w.box === 'triggerData') return t.triggerData?.[w.key] ?? (source === 'agent' ? t.contact?.[w.key] : undefined)
  return t.contact?.[w.key]
}

export function setTestValue(t: TestRunData, path: string, value: string, source?: string): TestRunData {
  const w = where(path, source)
  if (w.box === 'phone') return { ...t, phone: value }
  if (w.box === 'triggerData') return { ...t, triggerData: { ...t.triggerData, [w.key]: value } }
  return { ...t, contact: { ...t.contact, [w.key]: value } }
}

export const missingFields = (fields: RunInputField[], t: TestRunData): RunInputField[] => fields.filter(f => f.required && blank(testValue(t, f.path, f.source)))
