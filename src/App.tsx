import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePwa } from './platform/usePwa.ts'
import { useWorkspaceSession } from './platform/useWorkspaceSession.ts'
import { watchViewport } from './platform/viewport.ts'
import { addDays } from './core/domain.ts'
import type { Task } from './core/model.ts'
import type { WorkspaceRepository } from './storage/repository.ts'
import { Confirmation, Icon, Modal, WorkspaceContext, useWorkspace } from './ui/kit.tsx'
import type { ConfirmOptions, Decision } from './ui/kit.tsx'
import { useSwipe } from './ui/useSwipe.ts'
import { Welcome } from './features/Welcome.tsx'
import { Notes } from './features/notes/Notes.tsx'
import { Contacts, Space } from './features/Space.tsx'
import { TaskEditor } from './features/tasks/TaskEditor.tsx'
import { Alerts, DoneDialog, TaskDetail, TaskFeed } from './features/tasks/Timeline.tsx'

const titles = ['Мої задачі', 'Задачі підлеглим', 'Нотатки']
const labels = ['Моя задача', 'Задача підлеглому', 'Нова нотатка']
type Page = 'main' | 'space' | 'contacts'
type Prompt = { options: ConfirmOptions; resolve: (decision: Decision) => void }
type Pwa = ReturnType<typeof usePwa>

export function App({ repository }: { repository: WorkspaceRepository }) {
  const [message, setMessage] = useState<{ text: string; error: boolean }>()
  const toast = useCallback((text: string, error = false) => setMessage({ text, error }), [])
  useEffect(() => {
    if (!message) return
    const timeout = setTimeout(() => setMessage(undefined), message.error ? 6500 : 3200)
    return () => clearTimeout(timeout)
  }, [message])
  useEffect(watchViewport, [])
  const state = useWorkspaceSession(repository, toast)
  const pwa = usePwa(toast, state.busy)
  const [prompt, setPrompt] = useState<Prompt>()
  const confirm = useCallback((options: ConfirmOptions) => new Promise<Decision>(resolve => {
    setPrompt({ options, resolve: choice => { setPrompt(undefined); resolve(choice) } })
  }), [])
  const { session, save, reload, status } = state
  return <>
    {session ? <WorkspaceContext.Provider value={{ session, save, reload, toast, confirm }}>
      <WorkspaceView state={state} pwa={pwa} requestPersistence={repository.requestPersistence} />
      {prompt && <Confirmation {...prompt} />}
      {state.covered && <Modal id="privacy-cover" className="" labelledBy="privacy-title" onClose={() => {}}>
        <Icon name="mark" /><h2 id="privacy-title">НА КОНТРОЛІ</h2>
        <button id="show-workspace" type="button" className="btn btn-primary" onClick={state.uncover}>Показати записи</button>
      </Modal>}
    </WorkspaceContext.Provider> : status === 'opening'
      ? <div className="app-frame" aria-busy="true" aria-label="Відкриваю сховище" />
      : <Welcome pwa={pwa} damaged={status === 'damaged'} busy={state.busy} create={state.create} />}
    <div id="toast" className={'app-toast' + (message?.error ? ' error' : '')} role="status" aria-live="polite" hidden={!message}>{message?.text}</div>
  </>
}

interface ViewProps {
  pwa: Pwa
  state: ReturnType<typeof useWorkspaceSession>
  requestPersistence: WorkspaceRepository['requestPersistence']
}

function WorkspaceView({ pwa, state, requestPersistence }: ViewProps) {
  const { session, toast } = useWorkspace()
  const [page, setPage] = useState<Page>('main')
  const [tab, setTab] = useState(0)
  const [days, setDays] = useState([7, 7])
  const [reveal, setReveal] = useState<Record<number, string>>({})
  const [editor, setEditor] = useState<Task | null>()
  const [detail, setDetail] = useState<{ id: string; focusSteps: boolean }>()
  const [done, setDone] = useState(false)
  const [createNote, setCreateNote] = useState(0)
  const [createContact, setCreateContact] = useState(0)
  const feed = useRef<HTMLDivElement>(null)
  const isMain = page === 'main', isSpace = page === 'space', isContacts = page === 'contacts'
  const current = detail && session.tasks.find(task => task.id === detail.id)
  const through = (length: number) => addDays(state.today, length - 1)
  const next = (direction: number) => (tab + direction + titles.length) % titles.length
  const addLabel = isContacts ? 'Нова особа' : labels[tab]
  const move = (direction: number) => {
    if (isMain && !document.querySelector('dialog[open]')) setTab(next(direction))
  }
  const swipe = useSwipe(move, isMain)
  const open = (task: Task, focusSteps = false) => setDetail({ id: task.id, focusSteps })
  function create() {
    if (isContacts) return setCreateContact(n => n + 1)
    setPage('main')
    if (tab === 2) setCreateNote(n => n + 1)
    else setEditor(null)
  }
  async function more() {
    if (state.busy) return
    const updated = [...days]
    updated[tab] += 7
    try {
      await state.refreshCalendar(through(Math.max(...updated)))
      setDays(updated)
    } catch { toast('Не вдалося оновити календар.', true) }
  }
  function showDate(date: string) {
    if (isMain && tab < 2 && date > through(days[tab])) {
      setReveal(dates => ({ ...dates, [tab]: date }))
    }
  }
  useLayoutEffect(() => {
    if (feed.current) feed.current.scrollTop = 0
  }, [page, tab])
  useEffect(() => {
    setDays([7, 7])
    setReveal({})
  }, [state.today])
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.isComposing || event.repeat || !isMain ||
        (event.target as Element)?.closest?.('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open]')) return
      if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault()
        move(event.key === 'ArrowRight' ? 1 : -1)
      } else if (!event.altKey && event.code === (tab === 2 ? 'KeyN' : 'KeyT')) {
        event.preventDefault()
        create()
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  return <>
    <div className="app-frame">
      <main id="swipe-surface" {...swipe}>
        <header id="workspace-pager" className="feed-pager" aria-label="Перемикання розділів" hidden={!isMain}>
          <button id="screen-prev" className="pager-half-zone zone-left" type="button" aria-label={'Попередній розділ ' + titles[next(-1)]} onClick={() => move(-1)}><Icon name="chevron" /></button>
          <div className="feed-heading">
            <h1 id="screen-title" aria-live="polite">{titles[tab]}</h1>
            <div id="screen-dots" className="feed-dots" aria-hidden="true">{titles.map((name, i) => <span key={name} className={tab === i ? 'active' : ''} />)}</div>
          </div>
          <button id="screen-next" className="pager-half-zone zone-right" type="button" aria-label={'Наступний розділ ' + titles[next(1)]} onClick={() => move(1)}><Icon name="chevron" /></button>
        </header>
        <header id="contacts-header" className="space-header" hidden={!isContacts}><h1 className="space-heading">Книга підлеглих</h1></header>
        <header id="space-header" className="space-header" hidden={!isSpace}><h1 className="space-heading">Простір</h1></header>
        <div id="feed-scroll" ref={feed}>
          <div id="update-banner" className="update-banner" role="status" hidden={!pwa.waiting}>
            <span>Доступна нова версія додатка</span>
            <button id="apply-update-button" type="button" className="btn-inline-olive" onClick={pwa.apply}>Оновити зараз</button>
          </div>
          <Alerts onOpen={open} />
          {state.warning && <p id="storage-repair-note" className="storage-repair-note" role="alert">{state.warning}</p>}
          {isMain && tab !== 2 && <TaskFeed delegated={tab === 1} through={through(days[tab])} onMore={more}
            onOpen={open} reveal={reveal[tab]} onContacts={() => setPage('contacts')} />}
          <Notes active={isMain && tab === 2} createToken={createNote} />
          <Contacts active={isContacts} createToken={createContact} />
          <Space active={isSpace} pwa={pwa} onContacts={() => setPage('contacts')} onDone={() => setDone(true)}
            onDelete={state.remove} requestPersistence={requestPersistence} />
        </div>
      </main>
      <nav id="app-nav" className="bottom-nav" aria-label="Основне керування">
        <div className="nav-inner">
          <button id="space-back-button" type="button" className="nav-item nav-back" aria-label="Назад до робочих екранів" hidden={!isSpace}
            onClick={() => setPage('main')}><Icon name="arrow" /><span>Назад</span></button>
          <button id="contacts-back-button" type="button" className="nav-item nav-back" aria-label="Назад до Простору" hidden={!isContacts}
            onClick={() => setPage('space')}><Icon name="arrow" /><span>Назад</span></button>
          <button id="nav-add" type="button" className="add-button" aria-label={addLabel} title={addLabel} onClick={create}><svg aria-hidden="true"><use href="#i-plus" /></svg></button>
          <button id="nav-space" type="button" className={'nav-item nav-space-slot' + (isMain ? '' : ' active')} aria-current={isSpace ? 'page' : undefined}
            onClick={() => setPage(isSpace ? 'main' : 'space')}><Icon name="space" /><span>Простір</span></button>
        </div>
      </nav>
    </div>
    {done && <DoneDialog onOpen={open} onClose={() => setDone(false)} />}
    {current && <TaskDetail task={current} focusSteps={detail?.focusSteps} onClose={() => setDetail(undefined)}
      onEdit={() => { setDetail(undefined); setEditor(current) }} />}
    {editor !== undefined && <TaskEditor task={editor} delegated={editor?.delegated ?? tab === 1}
      through={through(Math.max(...days))} onClose={() => setEditor(undefined)} onReveal={showDate} />}
  </>
}
