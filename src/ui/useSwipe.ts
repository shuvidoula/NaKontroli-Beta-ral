import { useRef } from 'react'
import type { HTMLAttributes } from 'react'

export function useSwipe(move: (direction: number) => void, enabled = true, excluded = '.task-action,#load-more-days,.folder-bar-wrap') {
  const pointer = useRef<{ id: number; x: number; y: number; time: number } | null>(null)
  const suppress = useRef(false)
  const reset = () => {
    pointer.current = null
    document.documentElement.classList.remove('is-swiping')
  }
  const handlers: HTMLAttributes<HTMLElement> = {
    onPointerDown(e) {
      if (!e.currentTarget.contains(e.target as Node) || !e.isPrimary || e.button !== 0) return
      suppress.current = false
      if (!enabled || (e.target as Element).closest(excluded)) return
      pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp }
    },
    onPointerMove(e) {
      const p = pointer.current
      if (!p || e.pointerId !== p.id) return
      const x = Math.abs(e.clientX - p.x), y = Math.abs(e.clientY - p.y)
      if (y > 18 && y > x) return reset()
      if (x > 12 && x > 1.2 * y) {
        document.documentElement.classList.add('is-swiping')
        suppress.current = true
      }
    },
    onPointerCancel: reset,
    onPointerUp(e) {
      const p = pointer.current
      if (!p || e.pointerId !== p.id) return
      reset()
      const dx = e.clientX - p.x
      if (enabled && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(e.clientY - p.y) * 1.3 && e.timeStamp - p.time < 1800) {
        suppress.current = true
        move(dx < 0 ? 1 : -1)
      }
    },
    onClickCapture(e) {
      if (enabled && e.currentTarget.contains(e.target as Node) && e.detail && suppress.current) { e.preventDefault(); e.stopPropagation(); suppress.current = false }
    },
  }
  return handlers
}
