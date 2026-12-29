// ffmpeg helpers: an H.264 encoder fed frame by frame on stdin, and a contact sheet.
import { spawn, spawnSync } from 'node:child_process'

export function hasFfmpeg() {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-version'], { encoding: 'utf8' })
  return r.status === 0
}

function run(args) {
  const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] })
  let err = ''
  proc.stderr.on('data', d => { err += d })
  // A killed ffmpeg breaks the pipe; the close handler reports it, so neither may crash the run.
  proc.stdin?.on('error', () => {})
  const done = new Promise((resolve, reject) => {
    proc.on('error', reject)
    proc.on('close', code => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code ?? 'on a signal (out of memory?)'}: ${err.slice(-2000)}`))))
  })
  done.catch(() => {})
  return { proc, done }
}

// Frames arrive as JPEG (or PNG with png: true). Output: H.264 High, yuv420p, BT.709 limited range,
// AAC 48 kHz when a WAV is given, moov atom up front for streaming.
export function encoder({ out, fps, audio, png = false, crf = 18 }) {
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', png ? 'png' : 'mjpeg', '-i', 'pipe:0']
  if (audio) args.push('-i', audio)
  args.push('-map', '0:v:0')
  if (audio) args.push('-map', '1:a:0')
  args.push(
    '-vf', 'scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-threads', '4', '-x264-params', 'rc-lookahead=20', '-crf', String(crf), '-r', String(fps), '-g', String(fps * 2),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
  )
  if (audio) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest')
  args.push('-movflags', '+faststart', out)
  const { proc, done } = run(args)
  return {
    write: buf => new Promise((resolve, reject) => {
      if (proc.exitCode !== null) return reject(new Error('ffmpeg ended early'))
      if (proc.stdin.write(buf)) resolve()
      else proc.stdin.once('drain', resolve)
    }),
    end: () => { proc.stdin.end(); return done },
    kill: () => proc.kill('SIGKILL'),
  }
}

// Twelve evenly spaced frames tiled 6x2, for a quick look at a whole video.
export function contactSheet(mp4, out, frames) {
  const step = Math.max(1, Math.floor(frames / 12))
  const { done } = run(['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', mp4, '-vf', `select=not(mod(n\\,${step})),scale=270:-1,tile=6x2:padding=6:color=0x2a1016`, '-frames:v', '1', '-q:v', '3', out])
  return done
}

// Integrated loudness and true peak of the encoded file, measured the way the platforms do (EBU R128).
export function measureLoudness(file) {
  const r = spawnSync('ffmpeg', ['-nostats', '-hide_banner', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' })
  const s = (r.stderr || '').slice((r.stderr || '').lastIndexOf('Summary:'))
  const I = s.match(/I:\s+(-?[\d.]+) LUFS/), P = s.match(/Peak:\s+(-?[\d.]+) dBFS/)
  return I && P ? { lufs: +I[1], truePeak: +P[1] } : null
}
