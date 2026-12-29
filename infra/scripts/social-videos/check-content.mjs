#!/usr/bin/env node
// Checks the library before anything renders: sources resolve, every video's claims point at facts,
// no number appears that no fact states, no competitor is named, text fits, templates get their data.
// Usage: node check-content.mjs [--ids a,b] [--quiet]
import fs from 'node:fs'
import path from 'node:path'
import { FACTS, TOOL_PATHS } from './content/facts.mjs'
import { loadLibrary, TEMPLATES, THEMES, FORMATS, SERIES_INFO, byIds } from './content/library.mjs'
import { captions, plain, beatLine } from './content/captions.mjs'
import { REPO, readJson, pick } from './content/i18n.mjs'

const args = process.argv.slice(2)
const ids = args.includes('--ids') ? args[args.indexOf('--ids') + 1].split(',') : null
const quiet = args.includes('--quiet')
const errors = []
const warns = []
const err = (where, m) => errors.push(`${where}: ${m}`)
const warn = (where, m) => warns.push(`${where}: ${m}`)

// Not named in any video: other store builders and billing apps.
const COMPETITORS = ['shopify', 'dukaan', 'wix', 'woocommerce', 'bigcommerce', 'squarespace', 'instamojo', 'zoho', 'bikayi', 'meesho', 'magento', 'dotpe', 'vyapar', 'khatabook', 'mydukaan', 'godaddy', 'hostinger', 'webflow', 'kartrocket', 'storehippo', 'quicksell', 'swipe', 'petpooja', 'tally']
const EMOJI = /\p{Extended_Pictographic}/u

// 1. Every fact's sources resolve.
for (const [id, f] of Object.entries(FACTS)) {
  if (!f.claim || !Array.isArray(f.src) || !f.src.length) err(`fact ${id}`, 'needs a claim and at least one source')
  for (const s of f.src || []) {
    const [file, rest] = s.includes('#') ? s.split('#') : s.split('~')
    const abs = path.join(REPO, file)
    if (!fs.existsSync(abs)) { err(`fact ${id}`, `missing file ${file}`); continue }
    if (s.includes('#') && pick(readJson(file), rest) === undefined) err(`fact ${id}`, `no key ${rest} in ${file}`)
    if (s.includes('~') && !fs.readFileSync(abs, 'utf8').includes(rest)) err(`fact ${id}`, `${file} has no "${rest}"`)
  }
}

const iconFile = path.join(path.dirname(new URL(import.meta.url).pathname), 'stage/icons.js')
const ICONS = fs.existsSync(iconFile) ? Object.keys((await import(iconFile)).ICONS) : null

const numbersIn = s => (plain(s).replace(/(\d),(?=\d)/g, '$1').match(/\d+(\.\d+)?/g) || [])
const MOTIFS = ['mandala', 'diyas', 'colours', 'kolam', 'crescent', 'stars', 'rakhi', 'pookalam']

const videos = byIds(loadLibrary(), ids)
const seen = new Set()
for (const v of videos) {
  const at = `${v.file}:${v.id || '?'}`
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.id || '') || v.id.length > 48) err(at, 'id must be kebab-case, at most 48 characters')
  if (seen.has(v.id)) err(at, 'duplicate id')
  seen.add(v.id)
  if (!SERIES_INFO[v.series]) err(at, `unknown series ${v.series}`)
  if (!TEMPLATES.includes(v.template)) err(at, `unknown template ${v.template}`)
  if (v.theme && !THEMES.includes(v.theme)) err(at, `unknown theme ${v.theme}`)
  for (const f of v.formats) if (!FORMATS[f]) err(at, `unknown format ${f}`)
  if (!v.formats.includes('9x16')) err(at, 'every video has the 9x16 master')
  if (v.path && !['/tools', ...Object.values(TOOL_PATHS)].includes(v.path)) err(at, `path ${v.path} is not a free tool page`)
  if (!(v.duration >= 15 && v.duration <= 20)) err(at, 'duration must be 15 to 20 seconds')
  if (!v.title || plain(v.title).length > 80) err(at, 'title is required, at most 80 characters')

  const hook = plain(v.hook)
  if (!hook) err(at, 'hook is required')
  if (hook.length > 48) err(at, `hook is ${hook.length} characters; at most 48 so it lands in 2 seconds`)
  if (hook.split(/\s+/).length > 8) err(at, 'hook has more than 8 words')
  if (v.eyebrow && plain(v.eyebrow).length > 30) err(at, 'eyebrow is at most 30 characters')
  if (plain(v.cta).length > 32) err(at, 'cta line is at most 32 characters')

  const n = (v.beats || []).length
  if (n < 3 || n > 4) err(at, `needs 3 or 4 beats, has ${n}`)
  for (const [i, b] of (v.beats || []).entries()) {
    const line = beatLine(b)
    if (!line) err(at, `beat ${i + 1} has no text`)
    if (plain(b.text || '').length > 64) err(at, `beat ${i + 1} text is over 64 characters`)
    if (plain(b.title || '').length > 32) err(at, `beat ${i + 1} title is over 32 characters`)
    if (ICONS && b.icon && !ICONS.includes(b.icon)) err(at, `beat ${i + 1} icon ${b.icon} is not in stage/icons.js (run node build-icons.mjs)`)
  }
  if (ICONS && v.data.icon && !ICONS.includes(v.data.icon)) err(at, `icon ${v.data.icon} is not in stage/icons.js`)

  if (!v.caption || v.caption.length > 320) err(at, 'caption is required, at most 320 characters')
  if (!Array.isArray(v.facts) || !v.facts.length) err(at, 'list the facts the video relies on')
  for (const f of v.facts || []) if (!FACTS[f]) err(at, `unknown fact ${f}`)

  // Numbers on screen and in captions must be stated by one of the video's facts.
  const stated = new Set((v.facts || []).flatMap(f => numbersIn(FACTS[f]?.claim || '')))
  const ok = new Set((v.numbersOk || []).map(String))
  const texts = [v.title, v.hook, v.eyebrow, v.caption, v.cta, ...(v.beats || []).map(beatLine)]
  for (const t of texts) for (const num of numbersIn(t || '')) if (!stated.has(num) && !ok.has(num)) err(at, `the number ${num} in "${plain(t)}" is in none of its facts`)

  const all = [...texts, v.captionHi || '', JSON.stringify(v.data)].join(' ').toLowerCase()
  for (const c of COMPETITORS) if (new RegExp(`\\b${c}\\b`).test(all)) err(at, `names ${c}`)
  if (EMOJI.test(all)) err(at, 'no emoji')

  checkData(v, at)
  const cap = captions(v)
  if (cap.x.text.replace(/https:\/\/\S+/g, 'x'.repeat(23)).length > 280) err(at, 'X caption is over 280 characters')
  if (cap.youtube.title.length > 100) err(at, 'YouTube title is over 100 characters')
}

function checkData(v, at) {
  const d = v.data || {}
  const need = (cond, m) => cond || err(at, m)
  switch (v.template) {
    case 'storefront':
      need(d.store && d.slug && d.kind, 'storefront needs data.store, data.slug and data.kind')
      need(Array.isArray(d.products) && d.products.length >= 4, 'storefront needs 4 data.products')
      need(['upi', 'cod', 'card'].includes(d.pay || 'upi'), 'data.pay is upi, cod or card')
      break
    case 'chat':
      need(Array.isArray(d.messages) && d.messages.length >= 3 && d.messages.length <= 8, 'chat needs 3 to 8 data.messages')
      break
    case 'invoice':
      need(Array.isArray(d.items) && d.items.length >= 2 && d.items.length <= 4, 'invoice needs 2 to 4 data.items')
      need(d.seller && d.buyer, 'invoice needs data.seller and data.buyer')
      break
    case 'before-after':
      need(d.before?.notes?.length >= 3 && d.after?.rows?.length >= 3, 'before-after needs data.before.notes and data.after.rows (3 or more each)')
      break
    case 'scan':
      need(Array.isArray(d.scans) && d.scans.length >= 1 && d.scans.length <= 3, 'scan needs 1 to 3 data.scans')
      break
    case 'stat':
      need(v.beats.every(b => typeof b.value === 'number' && b.label), 'stat beats need a numeric value and a label')
      break
    case 'steps':
      need(v.beats.every(b => b.title && b.icon), 'steps beats need a title and an icon')
      break
    case 'checklist':
      need(d.app && d.icon, 'checklist needs data.app and data.icon')
      break
    case 'festive':
      need(MOTIFS.includes(d.motif), `festive needs data.motif, one of ${MOTIFS.join(', ')}`)
      break
    case 'dashboard':
      need(Array.isArray(d.kpis) && d.kpis.length >= 3, 'dashboard needs 3 or 4 data.kpis')
      break
    case 'parcel':
      need(d.from && d.to && d.carrier, 'parcel needs data.from, data.to and data.carrier')
      break
    case 'languages':
      need(d.lines?.length === 9 && d.lines.every(l => l.text), 'languages needs all 9 translations')
      break
  }
}

if (!quiet) {
  const count = k => Object.entries(videos.reduce((m, v) => ((m[v[k]] = (m[v[k]] || 0) + 1), m), {})).map(([a, b]) => `${a} ${b}`).join(', ')
  console.log(`${videos.length} videos`)
  console.log(`series: ${count('series')}`)
  console.log(`templates: ${count('template')}`)
  console.log(`renders: ${videos.reduce((n, v) => n + v.formats.length, 0)}`)
  const b1 = videos.filter(v => v.batch === 1).map(v => v.id)
  if (b1.length) console.log(`batch 1 (${b1.length}): ${b1.join(' ')}`)
}
for (const w of warns) console.log(`warning  ${w}`)
for (const e of errors) console.log(`error    ${e}`)
if (errors.length) {
  console.log(`${errors.length} error(s)`)
  process.exit(1)
}
