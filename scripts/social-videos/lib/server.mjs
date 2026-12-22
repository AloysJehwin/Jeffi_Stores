// Static server for the stage (ES modules do not load over file://), bound to 127.0.0.1.
// /spec/<id>/<fmt>.json serves a video spec for the preview scrubber.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' }

export function serve(root, { spec, port = 0 } = {}) {
  const base = path.resolve(root)
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const m = url.match(/^\/spec\/([\w-]+)\/(\w+)\.json$/)
    if (m && spec) {
      const body = spec(m[1], m[2])
      res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(body))
    }
    const file = path.resolve(base, '.' + (url === '/' ? '/stage/stage.html' : url))
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404)
      return res.end('not found')
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
    fs.createReadStream(file).pipe(res)
  })
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port })))
}
