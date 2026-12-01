import type { LexicalEditor } from 'lexical'

export function textNodes(root: HTMLElement): Text[] {
  const out: Text[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) out.push(walker.currentNode as Text)
  return out
}

/** The browser's CSS Custom Highlight registry (Chrome, Edge, Safari, Firefox 140+); null where missing. */
export function commandHighlights(): { set(name: string, h: unknown): void; delete(name: string): void; make(r: Range): unknown } | null {
  const reg = (CSS as unknown as { highlights?: { set(n: string, h: unknown): void; delete(n: string): void } }).highlights
  const Ctor = (globalThis as unknown as { Highlight?: new (r: Range) => unknown }).Highlight
  if (!reg || !Ctor) return null
  return { set: (n, h) => reg.set(n, h), delete: n => reg.delete(n), make: r => new Ctor(r) }
}

/** Brings the new block into view and flashes it, so it is never left below the fold. */
export function reveal(editor: LexicalEditor, key: string) {
  requestAnimationFrame(() => {
    const el = editor.getElementByKey(key)
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.classList.add('gl-flash')
    setTimeout(() => el.classList.remove('gl-flash'), 1600)
  })
}
