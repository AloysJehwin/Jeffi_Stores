import { describe, it, expect } from 'vitest'
import { wrapEmail } from '../src/mail-shell'

describe('wrapEmail', () => {
  it('passes full HTML documents through untouched', () => {
    const doc = '  <!DOCTYPE html><html><body>hi</body></html>'
    expect(wrapEmail(doc, {})).toBe(doc)
    expect(wrapEmail('<html><body>x</body></html>', { brand: 'B' })).toBe('<html><body>x</body></html>')
  })

  it('wraps a body with the brand, an escaped footer contact and the preheader', () => {
    const html = wrapEmail('<p>Order shipped</p>', { brand: 'Halo Audio', footerContact: 'help@halo.test <x>', preheader: 'On its way', replyHint: true })
    expect(html).toContain('<p>Order shipped</p>')
    expect(html).toContain('Halo Audio')
    expect(html).toContain('help@halo.test &lt;x&gt;')
    expect(html).toContain('On its way')
  })
})
