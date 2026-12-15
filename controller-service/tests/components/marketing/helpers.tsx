import { vi } from 'vitest'

// Shared by the marketing campaign component tests: native stand-ins for the kit's popover controls and a fetch stub.

export const SelectMock = ({ value, onChange, options, disabled, ariaLabel, placeholder }: any) => (
  <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
    {placeholder !== undefined && !options.some((o: any) => o.value === '') && <option value="">{placeholder}</option>}
    {options.map((o: any) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
)

export const DateMock = ({ value, onChange, disabled }: any) => <input aria-label="date and time" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} />

export type Call = { method: string; url: string; body: any }

/** Stubs fetch; `answer` returns { status?, json } for a call, or nothing for an empty 200. Returns the call log. */
export function stubApi(answer: (c: Call) => { status?: number; json?: unknown } | undefined | void): Call[] {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body
      const c = { method: (init.method ?? 'GET').toUpperCase(), url: String(url), body }
      calls.push(c)
      const r = answer(c) || {}
      const status = r.status ?? 200
      return { ok: status < 400, status, json: async () => r.json ?? {} } as Response
    })
  )
  return calls
}

/** The input, textarea or select under a kit FormField with this label. */
export function field(label: string, root: ParentNode = document): HTMLInputElement {
  const l = Array.from(root.querySelectorAll('label')).find(x => x.firstChild?.textContent === label)
  const el = l?.parentElement?.querySelector('input, textarea, select')
  if (!el) throw new Error(`No field labelled ${label}`)
  return el as HTMLInputElement
}
