import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { build as bundle, transform } from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const publicAssets = [
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/maskable-512.png', 'icons/apple-touch-icon.png',
]
const sha256 = data => createHash('sha256').update(data).digest('hex')

function readAsset(name) {
  const file = join(root, name)
  if (realpathSync(file) !== file) throw new Error(`Refusing symlink in release: ${name}`)
  return readFileSync(file)
}

function writeOutput(directory, files) {
  // Avoid overwriting unrelated files or silently deploying a stale bundle.
  const stat = lstatSync(directory, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw new Error(`Expected a real output directory: ${directory}`)
  if (stat) {
    for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
      const name = relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/')
      if (!entry.isDirectory() && (!entry.isFile() || !files.has(name))) {
        throw new Error(`Unexpected file in output directory: ${name}. Move it before building.`)
      }
    }
  }
  for (const [name, contents] of files) {
    const target = join(directory, name)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, contents)
  }
}

export async function build({ dev = false, outDir = 'dist' } = {}) {
  const target = 'es2022'
  const { version } = JSON.parse(readAsset('package.json').toString('utf8'))
  const license = readFileSync(new URL('./LICENSE', import.meta.resolve('react/package.json')), 'utf8')
  const { outputFiles } = await bundle({
    absWorkingDir: root,
    entryPoints: ['src/main.tsx'],
    platform: 'browser',
    target,
    jsx: 'automatic',
    format: 'esm',
    bundle: true,
    write: false,
    legalComments: 'inline',
    banner: { js: `/*! React, React DOM, Scheduler\n${license}*/` },
    minify: !dev,
    define: {
      __DEV__: String(dev),
      __APP_VERSION__: JSON.stringify(version),
      'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production'),
    },
  })
  const files = new Map([
    ['index.html', readAsset('index.html')],
    ['styles.css', readAsset('src/styles.css')],
    ['js/app.js', outputFiles[0].contents],
  ])
  for (const name of publicAssets) files.set(name, readAsset(`public/${name}`))

  const checksums = Object.fromEntries([...files].map(([name, bytes]) => [name, sha256(bytes)]))
  const source = readAsset('src/platform/sw.ts').toString('utf8')
  // Every change to the worker or its assets gets a separate cache.
  const fingerprint = sha256(source + '\0' + JSON.stringify(checksums)).slice(0, 24)
  const release = { version: `v${version}-${fingerprint}`, checksums }
  const { code } = await transform(source, {
    target,
    loader: 'ts',
    legalComments: 'inline',
    define: { __RELEASE__: JSON.stringify(release) },
  })
  files.set('sw.js', code)
  files.set('.nojekyll', readAsset('public/.nojekyll'))
  writeOutput(resolve(root, outDir), files)
  return release
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const { version } = await build()
  console.log(`Built dist/ (${version})`)
}
