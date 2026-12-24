// Keyboard geometry is independent of the layout viewport on mobile Safari.
export function watchViewport() {
  let frame = 0
  const viewport = window.visualViewport
  function sync() {
    frame = 0
    if (viewport && Math.abs(viewport.scale - 1) > .01) return
    const height = viewport?.height || window.innerHeight
    if (height <= 0) return
    const style = document.documentElement.style
    const inset = window.innerHeight - height
    style.setProperty('--panel-height', inset > 1 ? height + 'px' : '')
    style.setProperty('--panel-bottom-safe', inset > 100 ? '0px' : '')
    const top = Math.max(0, viewport?.offsetTop ?? 0)
    style.setProperty('--panel-top', top ? top + 'px' : '')
    const field = document.activeElement
    if (!field?.matches('dialog[open] input, dialog[open] textarea')) return
    const scroll = field.closest<HTMLElement>('.creator-scroll-body, .sheet')
    if (!scroll) return
    const area = scroll.getBoundingClientRect(), rect = field.getBoundingClientRect()
    if (rect.top < area.top || rect.height > area.height) scroll.scrollTop += rect.top - area.top - 4
    else if (rect.bottom > area.bottom) scroll.scrollTop += rect.bottom - area.bottom + (field.id === 'note-body' ? 16 : 4)
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(sync) }
  viewport?.addEventListener('resize', schedule)
  viewport?.addEventListener('scroll', schedule)
  window.addEventListener('resize', schedule)
  window.addEventListener('pageshow', schedule)
  document.addEventListener('focusin', schedule)
  sync()
  return () => {
    cancelAnimationFrame(frame)
    viewport?.removeEventListener('resize', schedule)
    viewport?.removeEventListener('scroll', schedule)
    window.removeEventListener('resize', schedule)
    window.removeEventListener('pageshow', schedule)
    document.removeEventListener('focusin', schedule)
  }
}
