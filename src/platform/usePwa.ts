import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

declare const __DEV__: boolean

type Toast = (message: string, error?: boolean) => void
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>
  userChoice: Promise<unknown>
}

const labels = {
  waiting: {
    detail: 'Закінчи редагування. Під час оновлення ця вкладка перезавантажиться.',
    title: 'Встановити готове оновлення',
  },
  ready: {
    detail: 'Офлайн-режим увімкнено. Файли перевірено. Спробуй запустити додаток у режимі польоту.',
    title: 'Перевірити оновлення',
  },
  checking: {
    detail: 'Перевіряємо файли для роботи без мережі.',
    title: 'Перевірити оновлення',
  },
  incomplete: {
    detail: 'Готовність до роботи офлайн не підтверджено. Для запуску може знадобитися мережа.',
    title: 'Повторити налаштування офлайн',
  },
}
type Status = keyof typeof labels

// The worker outlives renders. Each mounted instance owns its listeners and verification channel.
function watchWorker(publish: (status: Status) => void, toast: Toast, isBusy: () => boolean) {
  const scope = new URL('./', location.href).href
  const script = new URL('sw.js', scope).href
  const events = new AbortController()
  const { signal } = events
  let registration: ServiceWorkerRegistration | undefined
  let pageController: ServiceWorker | null = null
  let requestedWorker: ServiceWorker | null = null
  let checkedWorker: ServiceWorker | null = null
  let cache: 'checking' | 'ready' | 'incomplete' = 'incomplete'
  let cancelVerification: (() => void) | undefined
  let installing = false
  let reloadNeeded = false
  let reloading = false
  let lastCheck = 0

  function isOurs(reg?: ServiceWorkerRegistration): reg is ServiceWorkerRegistration {
    return reg?.scope === scope &&
      [reg.active, reg.waiting, reg.installing].every(worker => !worker || worker.scriptURL === script)
  }

  function status(): Status {
    if (isOurs(registration)) {
      const { active, waiting } = registration
      if (reloadNeeded || (active && waiting)) return 'waiting'
      if (active && active === checkedWorker && active.state === 'activated' && cache === 'ready') return 'ready'
      if (registration.installing || active?.state === 'activating' || cache === 'checking') return 'checking'
    }
    return installing ? 'checking' : 'incomplete'
  }

  function verify() {
    if (!isOurs(registration) || signal.aborted) return
    const worker = registration.active
    if (worker?.state !== 'activated' || (worker === checkedWorker && cache === 'checking')) return
    cancelVerification?.()
    checkedWorker = worker
    cache = 'checking'
    publish(status())
    const { port1, port2 } = new MessageChannel()
    const timer = window.setTimeout(() => finish(false), 12_000)
    cancelVerification = () => {
      window.clearTimeout(timer)
      port1.close()
    }
    function finish(ready: boolean) {
      if (signal.aborted || worker !== checkedWorker) return
      cancelVerification?.()
      cancelVerification = undefined
      cache = ready ? 'ready' : 'incomplete'
      refresh()
    }
    port1.onmessage = event => finish(event.data?.ready === true)
    try {
      worker.postMessage({ type: 'ENSURE_CACHE' }, [port2])
    } catch {
      finish(false)
    }
  }

  function refresh() {
    if (signal.aborted) return
    if (registration?.active !== checkedWorker) verify()
    publish(status())
  }

  function canReload() {
    return !reloading && !document.hidden && !isBusy() && !document.querySelector('dialog[open]')
  }

  function apply() {
    if (!isOurs(registration) || status() !== 'waiting' || reloading || signal.aborted) return
    if (!canReload()) {
      toast('Спершу збережи зміни та закрий вікно редагування.', true)
      return
    }
    if (reloadNeeded) {
      reloading = true
      window.location.reload()
      return
    }
    requestedWorker = registration.waiting
    try {
      requestedWorker?.postMessage({ type: 'SKIP_WAITING' })
    } catch {
      requestedWorker = null
      toast('Не вдалося активувати оновлення. Повтори спробу.', true)
    }
  }

  function controllerChanged() {
    const worker = navigator.serviceWorker.controller
    if (!isOurs(registration) || !worker || worker !== registration.active) return
    // First activation and an update requested by another tab must never reload this page.
    const requestedHere = worker === requestedWorker
    if (requestedHere || (pageController && pageController !== worker)) reloadNeeded = true
    pageController = worker
    requestedWorker = null
    refresh()
    if (requestedHere && canReload()) apply()
  }

  function watchInstalling() {
    if (!isOurs(registration)) return
    registration.installing?.addEventListener('statechange', refresh, { signal })
    refresh()
  }

  async function setup() {
    if (installing || signal.aborted) return
    lastCheck = Date.now()
    if (!window.isSecureContext || location.protocol === 'file:' || !('serviceWorker' in navigator)) return
    installing = true
    refresh()
    try {
      const container = navigator.serviceWorker
      container.addEventListener('controllerchange', controllerChanged, { signal })
      const existing = await container.getRegistration(scope)
      if (signal.aborted || (existing?.scope === scope && !isOurs(existing))) return
      const reg = isOurs(existing) && (existing.active || existing.installing || existing.waiting)
        ? existing
        : await container.register(script, { scope, updateViaCache: 'none' })
      if (signal.aborted || !isOurs(reg)) return
      if (registration !== reg) {
        registration = reg
        pageController = container.controller === reg.active ? reg.active : null
        reg.addEventListener('updatefound', watchInstalling, { signal })
        reg.active?.addEventListener('statechange', refresh, { signal })
        reg.waiting?.addEventListener('statechange', refresh, { signal })
        watchInstalling()
      }
      if (reg === existing && reg.active && !reg.waiting && !reg.installing && navigator.onLine) {
        void reg.update().catch(() => {})
      }
    } catch {
      registration = undefined
    } finally {
      installing = false
      refresh()
    }
  }

  async function checkForAppUpdate(manual = false) {
    if (manual || status() !== 'ready') verify()
    refresh()
    if (status() === 'waiting') {
      if (manual) apply()
      return
    }
    if (!navigator.onLine) {
      if (manual) toast('Для перевірки оновлень підключися до мережі.')
      return
    }
    if (!isOurs(registration) || !registration.active) {
      await setup()
      if (manual && !signal.aborted && !installing && !registration?.installing && !registration?.active) {
        toast('Не вдалося налаштувати офлайн-режим. Перевір мережу та дозволи браузера.', true)
      }
      return
    }
    try {
      lastCheck = Date.now()
      await registration.update()
      refresh()
      if (manual && !signal.aborted && status() !== 'waiting') {
        toast(registration.installing ? 'Завантажуємо оновлення…' : 'Оновлень немає.')
      }
    } catch {
      if (manual && !signal.aborted) toast('Не вдалося перевірити оновлення. Повтори спробу пізніше.', true)
    }
  }

  function checkIfDue(interval: number) {
    if (navigator.onLine && Date.now() - lastCheck > interval) void checkForAppUpdate()
  }

  window.addEventListener('online', () => void checkForAppUpdate(), { signal })
  window.addEventListener('offline', refresh, { signal })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkIfDue(300_000)
  }, { signal })
  const timer = window.setInterval(() => checkIfDue(1_800_000), 30_000)
  void setup()
  return {
    check: () => void checkForAppUpdate(true),
    verify,
    apply,
    stop() {
      events.abort()
      window.clearInterval(timer)
      cancelVerification?.()
    },
  }
}

function isInstallPrompt(event: Event): event is InstallPrompt {
  return 'prompt' in event && typeof event.prompt === 'function' && 'userChoice' in event
}

export function usePwa(toast: Toast, busy: boolean) {
  const [status, setStatus] = useState<Status>('incomplete')
  const [canInstall, setCanInstall] = useState(false)
  const prompt = useRef<InstallPrompt | null>(null)
  const worker = useRef<ReturnType<typeof watchWorker> | null>(null)
  const current = useRef({ toast, busy })
  useLayoutEffect(() => {
    current.current = { toast, busy }
  }, [toast, busy])

  useEffect(() => {
    function beforeInstall(event: Event) {
      if (!isInstallPrompt(event)) return
      event.preventDefault()
      const standalone = matchMedia('(display-mode: standalone)').matches ||
        ('standalone' in navigator && navigator.standalone === true)
      prompt.current = standalone ? null : event
      setCanInstall(!standalone)
    }
    function installed() {
      prompt.current = null
      setCanInstall(false)
      current.current.toast('Додаток встановлено')
    }
    window.addEventListener('beforeinstallprompt', beforeInstall)
    window.addEventListener('appinstalled', installed)
    if (!__DEV__) {
      worker.current = watchWorker(setStatus, (message, error) => current.current.toast(message, error),
        () => current.current.busy)
    }
    return () => {
      worker.current?.stop()
      worker.current = null
      window.removeEventListener('beforeinstallprompt', beforeInstall)
      window.removeEventListener('appinstalled', installed)
    }
  }, [])

  const install = useCallback(async () => {
    const event = prompt.current
    if (!event) return
    prompt.current = null
    setCanInstall(false)
    try {
      await event.prompt()
      await event.userChoice
    } catch {
      current.current.toast('Скористайся меню браузера для встановлення.', true)
    }
  }, [])
  const check = useCallback(() => {
    if (__DEV__) current.current.toast('Офлайн-режим доступний у збірці для публікації.')
    else worker.current?.check()
  }, [])
  const apply = useCallback(() => worker.current?.apply(), [])
  const verify = useCallback(() => worker.current?.verify(), [])
  return { waiting: status === 'waiting', ...labels[status], check, apply, canInstall, install, verify }
}
