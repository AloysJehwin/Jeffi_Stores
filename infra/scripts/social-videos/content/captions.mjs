// Caption, hashtags, link and file per platform for one video. Links carry UTM tags so the ecom
// site's attribution (infra/shared/store-core/src/lib/shared/attribution.ts) credits the post.
import { SERIES_INFO, URL } from './library.mjs'

const SITE = `https://${URL}`
const X_URL_LEN = 23 // X counts every link as 23 characters

export const plain = s => String(s || '').replace(/\*/g, '')

export function beatLine(b) {
  if (b.value != null) return plain(`${b.prefix || ''}${b.value}${b.suffix || ''} ${b.label || ''}`).trim()
  if (b.title) return plain(b.text ? `${b.title}: ${b.text}` : b.title)
  return plain(b.text)
}

export function link(v, platform) {
  return `${SITE}${v.path || '/'}?utm_source=${platform}&utm_medium=social&utm_campaign=product-videos&utm_content=${v.id}`
}

function hashtags(v, n) {
  const all = [...v.hashtags, ...(SERIES_INFO[v.series]?.tags || [])]
  return [...new Set(all.map(t => (t.startsWith('#') ? t : `#${t}`)))].slice(0, n)
}

function clip(text, max) {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).trim()}…`
}

// The format each platform should get, best first, from what the video was rendered in.
const PREFER = {
  instagram: ['9x16', '4x5', '1x1'],
  facebook: ['9x16', '4x5', '1x1'],
  linkedin: ['1x1', '4x5', '16x9', '9x16'],
  youtube: ['9x16', '16x9'],
  x: ['1x1', '16x9', '9x16'],
}

export function captions(v) {
  const hook = plain(v.hook)
  // Run-on lines need a full stop when the hook and caption share a line.
  const lead = /[.?!]$/.test(hook) ? hook : `${hook}.`
  const bullets = v.beats.map(b => `• ${beatLine(b)}`).join('\n')
  const cta = plain(v.cta)
  const out = {}
  const file = p => PREFER[p].find(f => v.formats.includes(f)) || v.formats[0]

  const ig = hashtags(v, 5)
  out.instagram = { format: file('instagram'), hashtags: ig, link: link(v, 'instagram'), text: `${hook}\n\n${v.caption}\n\n${bullets}\n\n${cta} at ${URL}${v.path || ''} (link in bio)\n\n${ig.join(' ')}` }

  const fb = hashtags(v, 3)
  out.facebook = { format: file('facebook'), hashtags: fb, link: link(v, 'facebook'), text: `${hook}\n\n${v.caption}\n\n${bullets}\n\n${cta}: ${link(v, 'facebook')}\n\n${fb.join(' ')}` }

  const li = hashtags(v, 4)
  out.linkedin = { format: file('linkedin'), hashtags: li, link: link(v, 'linkedin'), text: `${hook}\n\n${v.caption}\n\n${bullets}\n\n${cta}: ${link(v, 'linkedin')}\n\n${li.join(' ')}` }

  const yt = hashtags(v, 3)
  out.youtube = {
    format: file('youtube'),
    hashtags: yt,
    link: link(v, 'youtube'),
    title: clip(`${plain(v.title)} #Shorts`, 100),
    text: `${v.caption}\n\n${bullets}\n\n${cta}: ${link(v, 'youtube')}\n\n${yt.join(' ')}`,
  }

  const xt = hashtags(v, 2)
  const room = 280 - X_URL_LEN - 1 - xt.join(' ').length - 1
  out.x = { format: file('x'), hashtags: xt, link: link(v, 'x'), text: `${clip(`${lead} ${v.caption}`, room)} ${link(v, 'x')} ${xt.join(' ')}` }

  if (v.captionHi) out.hindi = { text: `${v.captionHi}\n\n${URL}${v.path || ''}` }
  return out
}
