import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEventHandler, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Session, Workspace } from '../core/model.ts'

export type ConfirmOptions = {
  title: string; text: string; submitLabel: string; secondaryLabel?: string; requireAck?: boolean
}
export type Decision = 'submit' | 'secondary' | 'cancel'
export interface WorkspaceContextValue {
  session: Session
  save: (changes: Partial<Workspace>) => Promise<void>
  reload: () => Promise<void>
  toast: (message: string, error?: boolean) => void
  confirm: (options: ConfirmOptions) => Promise<Decision>
}
export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)
export function useWorkspace() {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('Сховище не відкрите.')
  return value
}

export function Icon({ name, className = 'icon' }: { name: string; className?: string }) {
  return <svg className={className} aria-hidden="true"><use href={'#i-' + name} /></svg>
}

type ModalProps = {
  id: string
  className?: string
  labelledBy: string
  onClose: () => void
  initialFocus?: string
  onKeyDown?: KeyboardEventHandler<HTMLDialogElement>
  children: ReactNode
}

export function Modal({ id, className = 'sheet', labelledBy, onClose, initialFocus, onKeyDown, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const outside = useRef(false)
  const firstFocus = useRef(initialFocus)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const target = firstFocus.current ? dialog.querySelector<HTMLElement>(firstFocus.current) : null
    target?.setAttribute('autofocus', '')
    dialog.showModal()
    target?.removeAttribute('autofocus')
    if (target && target !== document.activeElement) target.focus({ preventScroll: true })
    return () => {
      dialog.close()
      window.dispatchEvent(new Event('notebook:modal-closed'))
    }
  }, [])
  return createPortal(
    <dialog ref={ref} id={id} className={className} aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
      onCancel={event => { event.preventDefault(); onClose() }}
      onPointerDown={event => { outside.current = event.target === event.currentTarget }}
      onPointerCancel={() => { outside.current = false }}
      onClick={event => {
        if (outside.current && event.target === event.currentTarget) onClose()
        outside.current = false
      }}
    >{children}</dialog>, document.body)
}

export function Confirmation({ options, resolve }: { options: ConfirmOptions; resolve: (decision: Decision) => void }) {
  const [ack, setAck] = useState(false)
  return <Modal id="confirm-dialog" labelledBy="confirm-title" onClose={() => resolve('cancel')} initialFocus="#confirm-cancel">
    <div className="sheet-handle" />
    <h2 id="confirm-title">{options.title}</h2>
    <p id="confirm-text" className="sheet-intro">{options.text}</p>
    {options.requireAck && <label id="confirm-ack-wrap" className="confirm-ack-row" htmlFor="confirm-ack-check">
      <input id="confirm-ack-check" className="form-check-input" type="checkbox" role="switch" checked={ack} onChange={e => setAck(e.target.checked)} />
      <span id="confirm-ack-label">Підтверджую безповоротне видалення всіх записів</span>
    </label>}
    <button id="confirm-submit" className="btn btn-danger primary-wide" type="button" disabled={options.requireAck && !ack}
      onClick={() => resolve('submit')}>{options.submitLabel}</button>
    {options.secondaryLabel && <button id="confirm-secondary" className="btn btn-outline-olive primary-wide" type="button"
      onClick={() => resolve('secondary')}>{options.secondaryLabel}</button>}
    <button id="confirm-cancel" className="btn btn-quiet" type="button" data-close="" onClick={() => resolve('cancel')}>Залишити</button>
  </Modal>
}

export interface DropdownOption {
  value: string; title: string; sub?: string; badge?: string | number; danger?: boolean; disabled?: boolean
}
interface DropdownProps {
  id: string; icon: string; label: string; options: DropdownOption[]; value: string
  onChange: (value: string) => void; className?: string; emptyHint?: string
  compact?: boolean; disabled?: boolean
}
export function Dropdown({ id, icon, label, options, value, onChange, className, emptyHint, compact, disabled }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const active = options.find(option => option.value === value) ?? options[0]
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }) }
  useLayoutEffect(() => {
    if (!open) return
    const target = menu.current?.querySelector<HTMLElement>('[aria-selected=true]') ?? menu.current?.querySelector<HTMLElement>('button')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
    const dismiss = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
      }
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', keydown, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', keydown, true)
    }
  }, [open])
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])
  return <div ref={root} id={id + '-dropdown'} className={'custom-dropdown ' + (className ?? '')}>
    <button ref={trigger} id={id + '-trigger'} type="button" disabled={disabled} aria-label={label} aria-controls={id + '-menu'}
      aria-haspopup="listbox" aria-expanded={open}
      className={'dropdown-trigger' + (compact ? ' compact-trigger' : '') + (active?.danger ? ' is-unassigned' : '')}
      onClick={() => setOpen(!open)} onKeyDown={e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true) }
      }}>
      <Icon className="icon dropdown-lead-icon" name={icon} />
      <span className="dropdown-trigger-copy">
        <span id={id + '-label'} className="dropdown-trigger-title">{active?.title ?? label}</span>
        {active?.sub && <span id={id + '-sub'} className="dropdown-trigger-sub">{active.sub}</span>}
      </span>
      {active?.badge != null && <span id={id + '-count'} className="dropdown-count-pill">{active.badge}</span>}
      <Icon name="chevron" className="icon dropdown-chevron" />
    </button>
    <div ref={menu} id={id + '-menu'} className="dropdown-menu" role="listbox" aria-label={label} hidden={!open}
      onKeyDown={e => {
        if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return
        e.preventDefault()
        const buttons = [...e.currentTarget.querySelectorAll('button:enabled')] as HTMLButtonElement[]
        const i = buttons.findIndex(b => b === document.activeElement)
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1
          : (i + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length
        buttons[next]?.focus()
      }}>
      {open && options.map(option => <button key={option.value} type="button" className={'dropdown-option' + (option.danger ? ' is-danger-opt' : '')}
        role="option" aria-selected={option.value === active?.value} disabled={option.disabled}
        tabIndex={option === active ? 0 : -1} data-value={option.value}
        onClick={() => { close(); if (option.value !== value) onChange(option.value) }}>
        <span className="dropdown-opt-copy">
          <span className="dropdown-opt-title">{option.title}</span>
          {option.sub && <span className="dropdown-opt-sub">{option.sub}</span>}
        </span>
        <span className="dropdown-opt-right">
          {option.badge != null && <span className="dropdown-opt-badge">{option.badge}</span>}
          <Icon name="check" className="icon dropdown-opt-check" />
        </span>
      </button>)}
      {emptyHint && <p className="dropdown-empty-hint">{emptyHint}</p>}
    </div>
  </div>
}
