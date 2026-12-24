// Preserve the pre-0.4.1 database only at the original deployment. New paths
// must never silently adopt or clear another deployment's existing records.
// This prevents accidental mixing, not access by other code on the same origin.
const ORIGINAL_PAGES_PATH = '/NaKontroli-Beta-rel/'

export function deploymentScope(href: string) {
  const { hostname, pathname } = new URL(href)
  const directory = pathname.endsWith('/index.html') ? pathname.slice(0, -'index.html'.length)
    : pathname.endsWith('/') ? pathname : pathname + '/'
  const original = hostname.endsWith('.github.io') ? ORIGINAL_PAGES_PATH : '/'
  const suffix = directory === original ? '' : '::' + encodeURIComponent(directory)
  return {
    database: 'na-kontroli-beta' + suffix,
    channel: 'na-kontroli-beta-sync' + suffix,
  }
}
