#!/usr/bin/env node
// Renders videos on the render box (never the laptop): set up in headless Chromium, seek each frame, pipe to ffmpeg.
// node render.mjs --batch 1 | --ids a,b | --series tip | --all; --smoke for stills, --serve <port> to preview. README has the rest.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { loadLibrary, FORMATS } from './content/library.mjs'
import { REPO } from './content/i18n.mjs'
import { serve } from './lib/server.mjs'
import { encoder, contactSheet, hasFfmpeg, measureLoudness } from './lib/ffmpeg.mjs'
import { synth, MUSIC } from './audio/synth.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

function parseArgs(argv) {
  const a = { jobs: 3, out: 'out', audio: 'synth', fps: 30 }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '')
    const flag = ['all', 'smoke', 'png', 'skip-existing'].includes(k)
    a[k] = flag ? true : argv[++i]
  }
  a.jobs = +a.jobs; a.fps = +a.fps
  return a
}

function loadPlaywright() {
  for (const base of [path.join(HERE, 'package.json'), path.join(REPO, 'package.json')]) {
    for (const name of ['playwright', '@playwright/test']) {
      try { return createRequire(base)(name) } catch { /* next */ }
    }
  }
  throw new Error('playwright not found: run npm install in the repo root, then npx playwright install chromium')
}

function pickVideos(args) {
  let vids = loadLibrary()
  if (args.ids) { const want = new Set(args.ids.split(',')); vids = vids.filter(v => want.has(v.id)) }
  if (args.batch) vids = vids.filter(v => String(v.batch) === String(args.batch))
  if (args.series) vids = vids.filter(v => v.series === args.series)
  if (!args.ids && !args.batch && !args.series && !args.all) throw new Error('say which videos: --ids, --batch, --series or --all')
  return vids
}

const spec = (video, fmt) => ({ video, fmt, W: FORMATS[fmt].w, H: FORMATS[fmt].h })

async function open(browser, base, video, fmt) {
  const { W, H } = spec(video, fmt)
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()) })
  page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url().replace(base, '')}`) })
  page.on('requestfailed', r => errors.push(`request failed: ${r.url()}`))
  await page.goto(`${base}/stage/stage.html`, { waitUntil: 'load' })
  const info = await page.evaluate(s => window.__setup(s), spec(video, fmt))
  if (errors.length) throw new Error(errors.join('\n'))
  return { context, page, info, errors }
}

const shot = (page, opts) => page.screenshot({ animations: 'disabled', caret: 'hide', ...opts })

async function renderJob(browser, base, video, fmt, args) {
  const dir = path.join(args.out, video.id)
  fs.mkdirSync(dir, { recursive: true })
  const mp4 = path.join(dir, `${video.id}-${fmt}.mp4`)
  if (args['skip-existing'] && fs.existsSync(mp4)) return { fmt, skipped: true }
  const t0 = Date.now()
  const { context, page, info, errors } = await open(browser, base, video, fmt)
  try {
    if (args.smoke || args.stills) {
      const times = args.stills ? args.stills.split(',').map(Number) : [info.cover, 4, (2.5 + info.duration - 3.4) / 2 + 1, info.duration - 3.4 - 0.3, info.duration - 0.05]
      fs.mkdirSync(path.join(dir, 'stills'), { recursive: true })
      for (const t of times) {
        await page.evaluate(x => window.__seek(x), t)
        await shot(page, { path: path.join(dir, 'stills', `${fmt}-${t.toFixed(2)}.jpg`), type: 'jpeg', quality: 88 })
      }
      if (errors.length) throw new Error(errors.join('\n'))
      return { fmt, stills: times.length, ms: Date.now() - t0 }
    }
    let wavPath = null, loudness = null
    if (args.audio === 'synth') {
      wavPath = path.join(dir, `.audio-${fmt}-${process.pid}.wav`)
      const a = synth({ seed: video.id, duration: info.duration, cues: info.cues })
      fs.writeFileSync(wavPath, a.wav)
      loudness = { lufs: a.lufs, truePeak: a.truePeak }
    }
    const part = mp4.replace(/\.mp4$/, `.part-${process.pid}.mp4`)
    const enc = encoder({ out: part, fps: args.fps, audio: wavPath, png: !!args.png })
    const frames = Math.round(info.duration * args.fps)
    try {
      for (let f = 0; f < frames; f++) {
        await page.evaluate(t => window.__seek(t), f / args.fps)
        await enc.write(await shot(page, args.png ? { type: 'png' } : { type: 'jpeg', quality: 95 }))
      }
      await enc.end()
    } catch (e) {
      enc.kill()
      fs.rmSync(part, { force: true })
      throw e
    }
    fs.renameSync(part, mp4)
    if (wavPath) loudness = measureLoudness(mp4) || loudness
    if (errors.length) throw new Error(errors.join('\n'))
    const cover = path.join(dir, `${video.id}-${fmt}-cover.jpg`)
    await page.evaluate(t => window.__seek(t), info.cover)
    await shot(page, { path: cover, type: 'jpeg', quality: 92 })
    if (wavPath) fs.rmSync(wavPath, { force: true })
    if (fmt === '9x16') await contactSheet(mp4, path.join(dir, `${video.id}-sheet.jpg`), frames)
    return { fmt, file: path.basename(mp4), cover: path.basename(cover), width: FORMATS[fmt].w, height: FORMATS[fmt].h, frames, duration: info.duration, bytes: fs.statSync(mp4).size, cues: info.cues.length, loudness, ms: Date.now() - t0 }
  } finally {
    await context.close()
  }
}

function writeMeta(args, video, results) {
  const file = path.join(args.out, video.id, 'meta.json')
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { formats: {} }
  for (const r of results) if (r.file) prev.formats[r.fmt] = r
  const meta = { id: video.id, title: video.title, duration: video.duration, fps: args.fps, music: args.audio === 'synth' ? MUSIC : null, renderedAt: new Date().toISOString(), formats: prev.formats }
  fs.writeFileSync(file, JSON.stringify(meta, null, 2))
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.serve) {
    const vids = new Map(loadLibrary().map(v => [v.id, v]))
    const { port } = await serve(HERE, { port: +args.serve, spec: (id, fmt) => (vids.has(id) && FORMATS[fmt] ? spec(vids.get(id), fmt) : null) })
    console.log(`preview: http://127.0.0.1:${port}/stage/stage.html?preview=<id>&f=9x16 (ssh -L ${port}:127.0.0.1:${port} to view)`)
    return
  }
  const videos = pickVideos(args)
  if (!videos.length) throw new Error('no videos matched')
  if (!args.smoke && !args.stills && !hasFfmpeg()) throw new Error('ffmpeg not found on PATH')
  if (!fs.existsSync(path.join(HERE, 'node_modules/gsap'))) throw new Error('run npm install in infra/scripts/social-videos first')
  const jobs = videos.flatMap(v => (args.formats ? args.formats.split(',') : v.formats).filter(f => v.formats.includes(f)).map(fmt => ({ v, fmt })))
  console.log(`${videos.length} videos, ${jobs.length} renders, ${args.jobs} at a time${args.smoke ? ' (smoke)' : ''}`)

  const { server, port } = await serve(HERE)
  const { chromium } = loadPlaywright()
  // The system Chrome when there is one (the render box has it), else Playwright's own Chromium.
  const launch = { args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb', '--hide-scrollbars'] }
  const browser = await chromium.launch({ ...launch, channel: 'chrome' }).catch(() => chromium.launch(launch))
  const failures = []
  let next = 0, doneCount = 0
  const worker = async () => {
    while (next < jobs.length) {
      const { v, fmt } = jobs[next++]
      try {
        // One retry: on a busy box the kernel may stop a render to free memory.
        const r = await renderJob(browser, `http://127.0.0.1:${port}`, v, fmt, args)
          .catch(async e => { console.log(`  ${v.id} ${fmt} retrying: ${String(e.message || e).split('\n')[0]}`); await new Promise(r => setTimeout(r, 15000)); return renderJob(browser, `http://127.0.0.1:${port}`, v, fmt, args) })
        if (r.file) writeMeta(args, v, [r])
        console.log(`[${++doneCount}/${jobs.length}] ${v.id} ${fmt} ${r.skipped ? 'skipped' : r.stills ? `${r.stills} stills` : `${(r.bytes / 1e6).toFixed(1)} MB`} ${r.ms ? `${(r.ms / 1000).toFixed(0)}s` : ''}`)
      } catch (e) {
        failures.push({ id: v.id, fmt, error: String(e.message || e).slice(0, 4000) })
        console.log(`[${++doneCount}/${jobs.length}] ${v.id} ${fmt} FAILED: ${String(e.message || e).split('\n')[0]}`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, args.jobs) }, worker))
  await browser.close()
  server.close()
  fs.mkdirSync(args.out, { recursive: true })
  fs.writeFileSync(path.join(args.out, 'render-log.json'), JSON.stringify({ at: new Date().toISOString(), args, failures }, null, 2))
  console.log(failures.length ? `${failures.length} failed, see ${args.out}/render-log.json` : 'all done')
  if (failures.length) process.exitCode = 1
}

main().catch(e => { console.error(e.message || e); process.exit(1) })
