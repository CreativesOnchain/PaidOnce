import fs from 'node:fs'
import { extname } from 'node:path'
import { createHash } from 'node:crypto'
const manifest = JSON.parse(fs.readFileSync('.openai/hosting.json', 'utf8'))
if (!manifest.project_id) throw Error('Missing project')
const files = {}
const types = {
  '.mjs': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
}
for (const dir of ['', 'assets/']) {
  for (const f of fs.readdirSync('web/' + dir, { withFileTypes: true })) {
    if (!f.isFile()) continue
    const file = dir + f.name
    const buf = fs.readFileSync('web/' + file)
    if (!types[extname(file)]) throw Error(file)
    files['/' + file] = [
      types[extname(file)],
      buf.toString('base64'),
      createHash('sha256').update(buf).digest('hex'),
    ]
  }
}
if (!files['/index.html'] || !files['/app.html'] || !files['/assets/checkout.mp4'])
  throw Error('Missing demo assets')
fs.mkdirSync('dist/server', { recursive: true })
fs.mkdirSync('dist/.openai', { recursive: true })
fs.writeFileSync(
  'dist/server/index.js',
  'const files=' + JSON.stringify(files) + ';\n' + fs.readFileSync('gateway.mjs', 'utf8'),
)
fs.writeFileSync('dist/.openai/hosting.json', JSON.stringify(manifest))
console.log('Packaged ' + Object.keys(files).length + ' public assets.')
