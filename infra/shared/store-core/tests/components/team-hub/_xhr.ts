import { vi } from 'vitest'

/** A hand-driven XMLHttpRequest: the test decides when progress and the response arrive. */
export class FakeXhr {
  static all: FakeXhr[] = []
  method = ''
  url = ''
  status = 0
  responseText = ''
  withCredentials = false
  aborted = false
  sent: any = null
  headers: Record<string, string> = {}
  upload: { onprogress: ((e: any) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  constructor() {
    FakeXhr.all.push(this)
  }
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v
  }
  send(body: any) {
    this.sent = body
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total })
  }
  respond(status: number, json: unknown) {
    this.status = status
    this.responseText = JSON.stringify(json)
    this.onload?.()
  }
}

export function stubXhr() {
  FakeXhr.all = []
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
  return FakeXhr.all
}

export const attachment = (over: Record<string, unknown> = {}) => ({ key: 'team-hub/a1/u1.pdf', url: 'https://s3/x?sig=1', name: 'a.pdf', type: 'application/pdf', size: 3, kind: 'file', ...over })
