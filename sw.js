var define_RELEASE_default = { version: "v0.4.2-6de3943cf8dab89424cd249a", checksums: { "index.html": "cb0c46125638171173a223a8e9f31bfa2f5854af76d47d24a281cadcc742b125", "styles.css": "c63d6b418d794c9f6d64030c525f7bff535be4705ceb0d83e4a33ce18b981091", "js/app.js": "a313d8c982f1f06da2b74aa0805a62706e35efb1e2d9001f89c0243a4dbcdcdf", "manifest.webmanifest": "b2e163666e6d6a9a4a8482570c108ab44b0d25acc1656739620cbef1c1f66df5", "icons/icon.svg": "955c22da36aba4cb672ef2151a3c32ee2b02e4db9f847949d7fcf0c3e4885dfc", "icons/icon-192.png": "1095448251860e2444c1119fa7f7e2f7ed2be566e3036313ae1780115afeee68", "icons/icon-512.png": "1af4b0fb210eec5c4ab9f941c6f31074f2454fde303c4998ea2c75aca6e422e7", "icons/maskable-512.png": "673a274c6e9896a65370754c2e0d4268528dd9456ed27c9809cc6748e769a34a", "icons/apple-touch-icon.png": "30925f5a147bf21f00c748c2723b4f280d02b5e69a087493c56a8af8cb7dd87d" } };
const worker = self;
const RELEASE = define_RELEASE_default;
const SCOPE_URL = new URL(worker.registration.scope);
const CACHE_PREFIX = `na-kontroli-beta::${encodeURIComponent(SCOPE_URL.href)}::`;
const CACHE_NAME = `${CACHE_PREFIX}${RELEASE.version}`;
const INDEX_URL = new URL("index.html", SCOPE_URL).href;
const APPLE_ICON_URL = new URL("icons/apple-touch-icon.png", SCOPE_URL).href;
const FILE_TYPES = {
  html: ["text/html"],
  css: ["text/css"],
  // Some static servers lack a specific MIME type for .webmanifest.
  webmanifest: ["application/manifest+json", "application/json", "application/octet-stream"],
  js: ["application/javascript", "text/javascript"],
  svg: ["image/svg+xml"],
  png: ["image/png"]
};
const ASSETS = new Map(Object.keys(RELEASE.checksums).map((path) => [new URL(path, SCOPE_URL).href, path]));
function canonicalURL(value) {
  const url = new URL(value);
  url.search = "";
  url.hash = "";
  return url.href;
}
async function isValidAsset(url, response) {
  const path = ASSETS.get(url);
  if (!path || response.status !== 200 || response.type !== "basic" || response.redirected || response.url !== url) return false;
  const mime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!FILE_TYPES[path.slice(path.lastIndexOf(".") + 1)]?.includes(mime)) return false;
  const body = await response.clone().arrayBuffer();
  if (!body.byteLength) return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
  const hex = Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("");
  return hex === RELEASE.checksums[path];
}
async function fetchVerifiedAsset(url) {
  const response = await fetch(url, {
    mode: "same-origin",
    credentials: "omit",
    redirect: "error",
    cache: "no-store"
  });
  if (!await isValidAsset(url, response)) throw new Error(`Invalid release asset: ${ASSETS.get(url)}`);
  return response;
}
async function populateCache() {
  const files = await Promise.all([...ASSETS.keys()].map(async (url) => [url, await fetchVerifiedAsset(url)]));
  const cache = await caches.open(CACHE_NAME);
  for (const [url, response] of files) await cache.put(url, response);
}
async function loadAsset(url, requireCache = false) {
  let cache;
  try {
    cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(url);
    if (cached && await isValidAsset(url, cached)) return cached;
  } catch (error) {
    if (requireCache) throw error;
  }
  const fresh = await fetchVerifiedAsset(url);
  if (requireCache) {
    if (!cache) throw new Error("Cache unavailable");
    await cache.put(url, fresh.clone());
  } else if (cache) {
    await cache.put(url, fresh.clone()).catch(() => {
    });
  }
  return fresh;
}
worker.addEventListener("install", (event) => {
  event.waitUntil(populateCache());
});
worker.addEventListener("message", (event) => {
  const source = event.source;
  if (!source || !("url" in source) || !source.url) return;
  const url = canonicalURL(source.url);
  if (url !== SCOPE_URL.href && url !== INDEX_URL) return;
  if (event.data?.type === "SKIP_WAITING") {
    event.waitUntil(worker.skipWaiting());
  } else if (event.data?.type === "ENSURE_CACHE") {
    event.waitUntil((async () => {
      const results = await Promise.allSettled([...ASSETS.keys()].map((asset) => loadAsset(asset, true)));
      event.ports?.[0]?.postMessage({ ready: results.every((result) => result.status === "fulfilled") });
    })());
  }
});
worker.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await worker.clients.claim();
  })());
});
worker.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  let url = canonicalURL(event.request.url);
  if (url === SCOPE_URL.href) url = INDEX_URL;
  if (url === `${SCOPE_URL.href}apple-touch-icon.png` || url === `${SCOPE_URL.href}apple-touch-icon-precomposed.png`) {
    url = APPLE_ICON_URL;
  }
  if (ASSETS.has(url)) {
    event.respondWith(loadAsset(url));
  } else if (url === `${SCOPE_URL.href}favicon.ico`) {
    event.respondWith(Promise.resolve(new Response(null, { status: 204 })));
  }
});
