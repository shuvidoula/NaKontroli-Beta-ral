import { useEffect, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, HTMLAttributes, PointerEvent } from 'react'

interface Drag {
  id: string
  pointer: number
  list: HTMLElement
  scroller: HTMLElement
  row: HTMLElement
  top: number
  x: number
  y: number
  index: number
  frame: number
  holdTimer: number
  moved: boolean
  held: boolean
}

function blockScroll(event: TouchEvent) {
  if (event.cancelable) event.preventDefault()
}

function cleanup(d: Drag) {
  clearTimeout(d.holdTimer)
  cancelAnimationFrame(d.frame)
  d.row.removeEventListener('touchmove', blockScroll)
  d.row.style.removeProperty('transform')
  d.row.style.removeProperty('z-index')
  d.row.style.removeProperty('position')
  d.list.querySelector('.drop-target')?.classList.remove('drop-target')
}

// Keep transient drag positions out of storage. Persist exactly once, on drop.
export function useReorder(ids: string[], onMove: (id: string, index: number) => void) {
  const drag = useRef<Drag | null>(null)
  const suppressClick = useRef(false)
  const [dragging, setDragging] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  function move(id: string, index: number) {
    if (index < 0 || index >= ids.length || index === ids.indexOf(id)) return
    onMove(id, index)
    setStatus('Нова позиція ' + (index + 1) + ' з ' + ids.length)
  }
  function finish(cancel = false) {
    const d = drag.current
    if (!d) return
    drag.current = null
    cleanup(d)
    setDragging(null)
    if (!cancel && d.moved) move(d.id, d.index)
  }
  useEffect(() => () => { if (drag.current) cleanup(drag.current) }, [])
  function position(d: Drag) {
    const box = d.scroller.getBoundingClientRect()
    if (d.y < box.top + 40) d.scroller.scrollTop -= 7
    if (d.y > box.bottom - 40) d.scroller.scrollTop += 7
    const rows = [...d.list.querySelectorAll<HTMLElement>('[data-sort-id]')]
    d.row.style.transform = ''
    const originalTop = d.row.getBoundingClientRect().top
    let nearest = Infinity
    rows.forEach((row, index) => {
      const r = row.getBoundingClientRect()
      const dist = Math.abs(d.y - r.top - r.height / 2)
      if (dist < nearest) { d.index = index; nearest = dist }
    })
    rows.forEach((row, i) => row.classList.toggle('drop-target', i === d.index && row !== d.row))
    d.row.style.transform = 'translateY(' + (d.y - originalTop - d.top) + 'px)'
  }
  function frame() {
    const d = drag.current
    if (!d) return
    if (!d.row.isConnected) { finish(true); return }
    position(d)
    d.frame = requestAnimationFrame(frame)
  }
  function start(e: PointerEvent<HTMLElement>, id: string, hold: boolean) {
    if (drag.current || !e.isPrimary || e.button !== 0) return
    suppressClick.current = false
    if (ids.length < 2) return
    const target = e.currentTarget
    const row = target.closest<HTMLElement>('[data-sort-id]')!
    const scroller = row.closest<HTMLElement>('.creator-scroll-body,#feed-scroll')
    if (!scroller || !row.parentElement) return
    if (!hold) e.preventDefault()
    target.setPointerCapture(e.pointerId)
    const d: Drag = { id, pointer: e.pointerId, list: row.parentElement, scroller, row,
      top: e.clientY - row.getBoundingClientRect().top, x: e.clientX, y: e.clientY,
      index: ids.indexOf(id), moved: false, frame: 0, holdTimer: 0, held: false }
    drag.current = d
    if (hold) {
      // Keep ordinary vertical scrolling intact until the card has actually been held.
      d.holdTimer = window.setTimeout(() => {
        d.holdTimer = 0
        d.held = true
        suppressClick.current = true
        setDragging(id)
        row.addEventListener('touchmove', blockScroll, { passive: false })
      }, e.pointerType === 'mouse' ? 170 : 230)
    }
  }
  function pointerProps<T extends HTMLElement>(id: string, hold: boolean): HTMLAttributes<T> {
    return {
      onPointerDown: e => start(e, id, hold),
      onPointerMove: e => {
        const d = drag.current
        if (!d || d.pointer !== e.pointerId) return
        if (d.holdTimer) {
          if (Math.hypot(d.x - e.clientX, d.y - e.clientY) > 8) finish(true)
          return
        }
        if (!d.moved) {
          if (Math.abs(d.y - e.clientY) < 5) return
          d.moved = true
          setDragging(id)
          d.row.style.position = 'relative'
          d.row.style.zIndex = '2'
          d.frame = requestAnimationFrame(frame)
        }
        d.y = e.clientY
      },
      onPointerUp: e => {
        const d = drag.current
        if (!d || d.pointer !== e.pointerId) return
        if (d.moved) { d.y = e.clientY; position(d) }
        finish()
      },
      onPointerCancel: e => { if (drag.current?.pointer === e.pointerId) finish(true) },
      onLostPointerCapture: e => { if (drag.current?.pointer === e.pointerId) finish(true) },
    }
  }
  const holdProps = (id: string): HTMLAttributes<HTMLDivElement> => ({
    ...pointerProps<HTMLDivElement>(id, true),
    onContextMenu: e => { if (drag.current?.held) e.preventDefault() },
    onClickCapture: e => {
      if (!suppressClick.current) return
      suppressClick.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  })
  const handleProps = (id: string): ButtonHTMLAttributes<HTMLButtonElement> => ({
    ...pointerProps<HTMLButtonElement>(id, false),
    onKeyDown: e => {
      if (e.key === 'Escape' && drag.current) { e.preventDefault(); finish(true) }
      if (drag.current || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
      e.preventDefault()
      const handle = e.currentTarget
      move(id, ids.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1))
      requestAnimationFrame(() => handle.scrollIntoView({ block: 'nearest' }))
    },
  })
  return { dragging, handleProps, holdProps, status }
}
