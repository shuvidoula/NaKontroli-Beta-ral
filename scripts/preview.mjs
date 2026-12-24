import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

export function serve(directory, defaultPort) {
  const root = resolve(import.meta.dirname, '..', directory)
  if (!existsSync(join(root, 'index.html'))) throw new Error('Спершу виконай npm run build')
  const port = Number(process.env.PORT || defaultPort)
  const host = '127.0.0.1'
  const server = createServer((req, res) => {
    if (req.headers.host !== host + ':' + port && req.headers.host !== 'localhost:' + port) return res.writeHead(403).end()
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    const path = req.url.split('?')[0]
    if (path === '/favicon.ico') return res.writeHead(204).end()
    const name = path === '/' ? 'index.html' : path.slice(1)
    if (!/^((index\.html|manifest\.webmanifest|styles\.css|sw\.js|js\/app\.js)|icons\/[\w-]+\.(svg|png))$/.test(name)) return res.writeHead(404).end()
    try {
      const content = readFileSync(join(root, name))
      res.writeHead(200, { 'Content-Type': types[extname(name)], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
      res.end(req.method === 'HEAD' ? undefined : content)
    } catch { res.writeHead(404).end() }
  })
  server.listen(port, host, () => console.log('НА КОНТРОЛІ · http://' + host + ':' + port + '/'))
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) serve('dist', 4173)
