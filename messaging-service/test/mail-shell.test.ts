import { describe, it, expect } from 'vitest'
import { shellIn, wrapEmail } from '../src/mail-shell'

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

  it("puts the store's address above the contact line, escaped", () => {
    const html = wrapEmail('<p>x</p>', { brand: 'Halo Audio', footerAddress: 'Musterstraße 1 & 2, 20095 Hamburg', footerContact: 'help@halo.test' })
    expect(html).toContain('Musterstraße 1 &amp; 2, 20095 Hamburg')
    expect(html.indexOf('Musterstraße')).toBeLessThan(html.indexOf('help@halo.test'))
    expect(wrapEmail('<p>x</p>', { brand: 'Halo Audio', footerAddress: ' ', footerContact: 'help@halo.test' })).not.toContain('<p> </p>')
  })

  it('a mail sent in Hindi: lang on <html>, the reply line and default kicker in Hindi; a store kicker is kept', async () => {
    const words = await shellIn('hi', 'Notifications')
    expect(words.lang).toBe('hi')
    expect(words.kicker).not.toBe('Notifications')
    const html = wrapEmail('<p>x</p>', { brand: 'Halo Audio', replyHint: true, ...words })
    expect(html).toContain('<html lang="hi">')
    expect(html).toContain(words.replyHintText!)
    expect(html).not.toContain('You can reply to this email')
    expect((await shellIn('hi', 'Order update')).kicker).toBe('Order update')
  })

  it('English or no language: the shell as before', async () => {
    expect(await shellIn('en', 'Notifications')).toEqual({ kicker: 'Notifications' })
    expect(await shellIn(null)).toEqual({ kicker: undefined })
  })
})
