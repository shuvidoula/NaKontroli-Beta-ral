// scripts/build.mjs supplies the checksums for the exact files shipped together.
declare const __RELEASE__: { version: string, checksums: Record<string, string> }

const worker = self as ServiceWorkerGlobalScope & typeof globalThis
const RELEASE = __RELEASE__
const SCOPE_URL = new URL(worker.registration.scope)
const CACHE_PREFIX = `na-kontroli-beta::${encodeURIComponent(SCOPE_URL.href)}::`
const CACHE_NAME = `${CACHE_PREFIX}${RELEASE.version}`
const INDEX_URL = new URL('index.html', SCOPE_URL).href
const APPLE_ICON_URL = new URL('icons/apple-touch-icon.png', SCOPE_URL).href
const FILE_TYPES: Record<string, string[]> = {
  html: ['text/html'],
  css: ['text/css'],
  // Some static servers lack a specific MIME type for .webmanifest.
  webmanifest: ['application/manifest+json', 'application/json', 'application/octet-stream'],
  js: ['application/javascript', 'text/javascript'],
  svg: ['image/svg+xml'],
  png: ['image/png'],
}

const ASSETS = new Map(Object.keys(RELEASE.checksums).map(path => [new URL(path, SCOPE_URL).href, path]))

function canonicalURL(value: string) {
  const url = new URL(value)
  url.search = ''
  url.hash = ''
  return url.href
}

async function isValidAsset(url: string, response: Response) {
  const path = ASSETS.get(url)
  if (!path || response.status !== 200 || response.type !== 'basic' ||
      response.redirected || response.url !== url) return false
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (!FILE_TYPES[path.slice(path.lastIndexOf('.') + 1)]?.includes(mime)) return false
  const body = await response.clone().arrayBuffer()
  if (!body.byteLength) return false
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body))
  const hex = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('')
  return hex === RELEASE.checksums[path]
}

async function fetchVerifiedAsset(url: string) {
  const response = await fetch(url, {
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
  })
  if (!await isValidAsset(url, response)) throw new Error(`Invalid release asset: ${ASSETS.get(url)}`)
  return response
}

async function populateCache() {
  // A partial deployment must not replace a working release.
  const files = await Promise.all([...ASSETS.keys()].map(async url => [url, await fetchVerifiedAsset(url)] as const))
  const cache = await caches.open(CACHE_NAME)
  for (const [url, response] of files) await cache.put(url, response)
}

async function loadAsset(url: string, requireCache = false) {
  let cache: Cache | undefined
  try {
    cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(url)
    if (cached && await isValidAsset(url, cached)) return cached
  } catch (error) {
    if (requireCache) throw error
    // A storage error need not prevent online use.
  }
  const fresh = await fetchVerifiedAsset(url)
  if (requireCache) {
    if (!cache) throw new Error('Cache unavailable')
    await cache.put(url, fresh.clone())
  } else if (cache) {
    await cache.put(url, fresh.clone()).catch(() => {})
  }
  return fresh
}

worker.addEventListener('install', event => {
  event.waitUntil(populateCache())
})

worker.addEventListener('message', event => {
  const source = event.source
  if (!source || !('url' in source) || !source.url) return
  const url = canonicalURL(source.url)
  if (url !== SCOPE_URL.href && url !== INDEX_URL) return
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(worker.skipWaiting())
  } else if (event.data?.type === 'ENSURE_CACHE') {
    event.waitUntil((async () => {
      const results = await Promise.allSettled([...ASSETS.keys()].map(asset => loadAsset(asset, true)))
      event.ports?.[0]?.postMessage({ ready: results.every(result => result.status === 'fulfilled') })
    })())
  }
})

worker.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names
      .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map(name => caches.delete(name)))
    await worker.clients.claim()
  })())
})

worker.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  let url = canonicalURL(event.request.url)
  if (url === SCOPE_URL.href) url = INDEX_URL
  if (url === `${SCOPE_URL.href}apple-touch-icon.png` || url === `${SCOPE_URL.href}apple-touch-icon-precomposed.png`) {
    url = APPLE_ICON_URL
  }
  if (ASSETS.has(url)) {
    event.respondWith(loadAsset(url))
  } else if (url === `${SCOPE_URL.href}favicon.ico`) {
    event.respondWith(Promise.resolve(new Response(null, { status: 204 })))
  }
})
