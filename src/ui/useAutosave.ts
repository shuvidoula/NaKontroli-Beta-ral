import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

type State = 'idle' | 'saving' | 'saved' | 'error'
function savedAt(iso: string) {
  return 'Збережено · ' + new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
}

// Only one write at a time. An edit during a write schedules the newer revision
// and a failed write leaves the draft open and retryable.
export function useAutosave(commit: () => Promise<void>, initialSavedAt?: string) {
  const fn = useRef(commit)
  useLayoutEffect(() => { fn.current = commit })
  const pending = useRef({ revision: 0, committed: 0, debounce: 0, deadline: 0, flight: null as Promise<void> | null })
  const [state, setState] = useState<State>(initialSavedAt ? 'saved' : 'idle')
  const [error, setError] = useState<Error | null>(null)
  const [last, setLast] = useState(initialSavedAt)
  const clear = useCallback(() => {
    const entry = pending.current
    clearTimeout(entry.debounce)
    clearTimeout(entry.deadline)
    entry.deadline = entry.debounce = 0
  }, [])
  const flush = useCallback(async () => {
    clear()
    const q = pending.current
    if (q.flight) return q.flight
    if (q.committed === q.revision) return
    q.flight = Promise.resolve().then(async () => {
      while (q.committed < q.revision) {
        const revision = q.revision
        await fn.current()
        q.committed = Math.max(revision, q.committed)
      }
      setLast(new Date().toISOString())
      setError(null)
      setState('saved')
    }).catch((cause: unknown) => {
      const failure = cause instanceof Error ? cause : new Error('Не вдалося зберегти зміни.')
      setError(failure)
      setState('error')
      throw failure
    }).finally(() => { q.flight = null })
    return q.flight
  }, [clear])
  const markDirty = useCallback((immediate = false) => {
    const q = pending.current
    q.revision++
    setState('saving')
    setError(null)
    clearTimeout(q.debounce)
    const save = () => { void flush().catch(() => {}) }
    q.debounce = window.setTimeout(save, immediate ? 0 : 280)
    if (!q.deadline) q.deadline = window.setTimeout(save, 1400)
  }, [flush])
  const cancel = useCallback(async () => {
    const q = pending.current
    clear()
    q.committed = q.revision
    await q.flight?.catch(() => {})
    setError(null)
    setState('idle')
  }, [clear])
  useEffect(() => {
    const save = () => { void flush().catch(() => {}) }
    const visibility = () => { if (document.hidden) save() }
    const leave = (event: BeforeUnloadEvent) => {
      const q = pending.current
      if (q.revision !== q.committed) { save(); event.preventDefault(); event.returnValue = true }
    }
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('beforeunload', leave)
    return () => {
      clear()
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('beforeunload', leave)
    }
  }, [clear, flush])
  const status = state === 'error' ? 'Помилка збереження' : state === 'saving' ? 'Збереження…'
    : state === 'saved' && last ? savedAt(last) : 'Автозбереження'
  return { markDirty, flush, cancel, status, state, error, dirty: pending.current.revision !== pending.current.committed }
}
