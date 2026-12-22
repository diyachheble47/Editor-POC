import type { LexicalEditor } from 'lexical'

/**
 * Keeps the page scrolled to the newest text while the AI writes into the editor.
 * Streaming updates never scroll by themselves (they are tagged skip-scroll-into-view),
 * so this follows the bottom instead. Scrolling up with the wheel, touch or keys pauses it;
 * coming back near the bottom resumes it. Returns a function that stops following.
 */
export function followStream(editor: LexicalEditor): () => void {
  const scroller = editor.getRootElement()?.closest('.editor-area-scroll') as HTMLElement | null
  if (!scroller) return () => {}
  let following = true
  let frame = 0
  const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48
  const pause = () => { following = false }
  const onWheel = (e: WheelEvent) => { if (e.deltaY < 0) pause() }
  const onKey = (e: KeyboardEvent) => { if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) pause() }
  const onScroll = () => { if (nearBottom()) following = true }
  const off = editor.registerUpdateListener(() => {
    if (!following || frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (following) scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight
    })
  })
  scroller.addEventListener('wheel', onWheel, { passive: true })
  scroller.addEventListener('touchmove', pause, { passive: true })
  scroller.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('keydown', onKey)
  return () => {
    off()
    if (frame) cancelAnimationFrame(frame)
    scroller.removeEventListener('wheel', onWheel)
    scroller.removeEventListener('touchmove', pause)
    scroller.removeEventListener('scroll', onScroll)
    window.removeEventListener('keydown', onKey)
  }
}
