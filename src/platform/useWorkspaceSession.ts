import { useCallback, useEffect, useRef, useState } from 'react'
import { deploymentScope } from './deployment.ts'
import { calendarPatch } from '../core/calendar.ts'
import { StorageError, addDays, localToday } from '../core/domain.ts'
import type { Session, Workspace } from '../core/model.ts'
import type { WorkspaceRepository } from '../storage/repository.ts'

type State = 'opening' | 'empty' | 'ready' | 'damaged'
type Toast = (text: string, error?: boolean) => void
const dialogOpen = () => !!document.querySelector('dialog[open]')
const missing = (e: unknown) => e instanceof StorageError && ['INVALID_SESSION', 'PROFILE_NOT_FOUND'].includes(e.code)
const conflict = (e: unknown) => e instanceof StorageError && e.code === 'CONFLICT'

/** Session identity belongs to the adapter. React gets a new snapshot wrapper on every commit. */
export function useWorkspaceSession(repository: WorkspaceRepository, toast: Toast) {
  const [view, setView] = useState<{ session: Session | null; status: State }>({ session: null, status: 'opening' })
  const [busy, setBusy] = useState(false)
  const [warning, setWarning] = useState('')
  const [today, setToday] = useState(localToday)
  const [covered, setCovered] = useState(false)
  const active = useRef<Session | null>(null)
  const operations = useRef(0)
  const syncPending = useRef(false)
  const drain = useRef(() => {})
  const channel = useRef<BroadcastChannel | null>(null)
  const [tabId] = useState(() => globalThis.crypto?.randomUUID?.() ?? String(Math.random()))
  const horizon = useRef(addDays(today, 6))
  const enter = useCallback(() => {
    operations.current++
    setBusy(true)
  }, [])
  const leave = useCallback(() => {
    if (--operations.current === 0) {
      setBusy(false)
      queueMicrotask(() => drain.current())
    }
  }, [])
  const notify = useCallback(() => {
    try { channel.current?.postMessage({ type: 'workspace-updated', tabId }) } catch { /* closed tab */ }
  }, [tabId])
  const publish = useCallback((session: Session) => {
    if (active.current === session) setView({ session, status: 'ready' })
  }, [])
  const clear = useCallback(() => {
    repository.revokeSession(active.current)
    active.current = null
    horizon.current = addDays(localToday(), 6)
    setCovered(false)
    setWarning('')
    setView({ session: null, status: 'empty' })
  }, [repository])

  const save = useCallback(async (changes: Partial<Workspace>) => {
    const target = active.current
    if (!target) throw new StorageError('INVALID_SESSION', 'Сховище не відкрите.')
    enter()
    try {
      await repository.saveWorkspace(target, changes)
      publish(target)
      notify()
    } catch (error) {
      if (conflict(error) || missing(error)) syncPending.current = true
      throw error
    } finally { leave() }
  }, [repository, enter, leave, publish, notify])

  const refreshCalendar = useCallback(async (through = horizon.current) => {
    const target = active.current
    if (!target) return
    horizon.current = through
    try {
      const patch = calendarPatch(target, through)
      if (patch) await save(patch)
      setWarning('')
    } catch (e) {
      if (missing(e)) throw e
      setWarning('Не вдалося оновити повторення. ' + (e instanceof StorageError ? e.message : 'Спробуй ще раз.'))
    }
  }, [save])

  const open = useCallback(async (create = false, name?: string) => {
    if (operations.current || active.current) return
    enter()
    try {
      let session: Session | null = null
      if (create) {
        try { session = await repository.createSpace(name); notify() }
        catch (e) { if (!(e instanceof StorageError && e.code === 'SPACE_EXISTS')) throw e }
      }
      if (!session) {
        const result = await repository.openExistingSpace()
        if (!result.session) { setView({ session: null, status: result.status }); return }
        session = result.session
      }
      active.current = session
      await refreshCalendar()
      publish(session)
    } catch (e) {
      clear()
      setView({ session: null, status: 'damaged' })
      toast(e instanceof StorageError ? e.message : 'Не вдалося відкрити локальне сховище.', true)
    } finally { leave() }
  }, [repository, toast, enter, leave, notify, clear, refreshCalendar, publish])

  // Explicitly reloading a draft is permitted only when requested by its editor.
  const reload = useCallback(async (background = false) => {
    const target = active.current
    if (!target) return open()
    if (background && (dialogOpen() || operations.current)) { syncPending.current = true; return }
    enter()
    syncPending.current = false
    try {
      const applied = await repository.reloadSession(target, () =>
        active.current === target && (!background || (!dialogOpen() && operations.current === 1)))
      if (!applied) { if (active.current === target) syncPending.current = true; return }
      if (background && !dialogOpen()) await refreshCalendar()
      publish(target)
    } catch (e) {
      if (missing(e)) { clear(); syncPending.current = true }
      if (!background) throw e
      if (!missing(e)) toast('Не вдалося оновити записи з іншої вкладки.', true)
    } finally { leave() }
  }, [repository, open, enter, leave, publish, refreshCalendar, clear, toast])

  const remove = useCallback(async () => {
    const target = active.current
    if (!target) return
    enter()
    try {
      await repository.deleteSpace(target)
      clear()
      notify()
      toast('Локальне сховище повністю очищено')
    } catch (e) {
      syncPending.current = true
      throw e
    } finally { leave() }
  }, [repository, enter, leave, clear, notify, toast])

  useEffect(() => {
    function requestSync() { syncPending.current = true; drain.current() }
    drain.current = () => {
      if (!syncPending.current || operations.current || dialogOpen()) return
      syncPending.current = false
      void reload(true)
    }
    function afterClose() { queueMicrotask(() => drain.current()) }
    function dayChanged() {
      const date = localToday()
      setToday(old => old === date ? old : date)
      return date
    }
    function leavePage() {
      document.documentElement.classList.add('app-concealed')
      if (active.current?.settings.hideOnReturn) setCovered(true)
    }
    function resume() {
      if (document.hidden) return leavePage()
      document.documentElement.classList.remove('app-concealed')
      dayChanged()
      requestSync()
    }
    try {
      channel.current = new BroadcastChannel(deploymentScope(location.href).channel)
      channel.current.onmessage = ({ origin, data }) => {
        if (origin && origin !== location.origin) return
        if (data?.type === 'workspace-updated' && typeof data.tabId === 'string' &&
          data.tabId !== tabId && data.tabId.length <= 64) requestSync()
      }
    } catch { /* visibility refresh is also available without BroadcastChannel */ }
    document.documentElement.classList.toggle('app-concealed', document.hidden)
    window.addEventListener('notebook:modal-closed', afterClose)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pagehide', leavePage)
    window.addEventListener('pageshow', resume)
    const timer = window.setInterval(dayChanged, 30000)
    void open()
    return () => {
      drain.current = () => {}
      channel.current?.close()
      window.removeEventListener('notebook:modal-closed', afterClose)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pagehide', leavePage)
      window.removeEventListener('pageshow', resume)
      clearInterval(timer)
      repository.revokeSession(active.current)
    }
  }, [open, reload, repository, tabId])

  useEffect(() => {
    horizon.current = addDays(today, 6)
    if (active.current) { syncPending.current = true; drain.current() }
  }, [today])

  return { ...view, busy, today, warning, covered, uncover: () => setCovered(false),
    create: (name?: string) => open(view.status === 'empty', name), save, reload, remove, refreshCalendar }
}
