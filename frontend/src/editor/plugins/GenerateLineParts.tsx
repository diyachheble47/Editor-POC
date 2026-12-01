import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { composeAgentPrompt, TEMPLATES } from './generateLineLogic'
import type { AgentKind, Review } from './generateLineLogic'
import type { LexicalEditor } from 'lexical'

/**
 * The fill-in sentence after "/agent workbook": blanks with grey hints that Tab moves between,
 * a last box for anything else, and an Enter button. Enter in any box runs it (the topic is needed).
 */
export function AgentTemplate({ kind, pos, autoFocus, onRun, onBack }: {
  kind: AgentKind
  pos: { caretX: number; caretY: number; caretH: number; font: string }
  autoFocus: boolean
  onRun: (prompt: string) => void
  onBack: () => void
}) {
  const parts = TEMPLATES[kind]
  const blanks = parts.filter((p): p is { hint: string } => typeof p !== 'string')
  const [values, setValues] = useState<string[]>(() => blanks.map(() => ''))
  const [extra, setExtra] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const ready = values[0].trim().length > 0

  useEffect(() => {
    if (autoFocus) root.current?.querySelector('input')?.focus()
  }, [autoFocus])

  const run = () => {
    if (!ready) { root.current?.querySelector('input')?.focus(); return }
    onRun(composeAgentPrompt(kind, values, extra))
  }
  const onKey = (i: number, empty: boolean) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation() // the editor must not see these keys
    if (e.key === 'Enter') { e.preventDefault(); run() }
    else if (e.key === 'Escape') { e.preventDefault(); onBack() }
    else if (e.key === 'Backspace' && empty && i === 0) { e.preventDefault(); onBack() }
  }
  let b = -1
  return (
    <div
      ref={root}
      className="gl-tpl"
      style={{ left: pos.caretX + 6, top: pos.caretY, height: pos.caretH, font: pos.font }}
    >
      {parts.map((part, k) => {
        if (typeof part === 'string') return <span key={k} className="gl-tpl-word">{part}</span>
        const i = ++b
        return (
          <input
            key={k}
            className="gl-tpl-field"
            value={values[i]}
            placeholder={part.hint}
            size={Math.max(part.hint.length, values[i].length + 1)}
            maxLength={80}
            spellCheck={false}
            aria-label={part.hint.replace('e.g. ', 'For example ')}
            onChange={e => setValues(v => v.map((x, n) => (n === i ? e.target.value : x)))}
            onKeyDown={onKey(i, values[i] === '')}
          />
        )
      })}
      <input
        className="gl-tpl-field gl-tpl-extra"
        value={extra}
        placeholder="anything else…"
        size={Math.max(14, extra.length + 1)}
        maxLength={300}
        spellCheck={false}
        aria-label="Anything else to include"
        onChange={e => setExtra(e.target.value)}
        onKeyDown={onKey(blanks.length, false)}
      />
      {ready && (
        <button type="button" className="gl-tpl-enter" onClick={run} title="Run (Enter)" aria-label="Run">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 5v7a3 3 0 0 1-3 3H5" /><path d="m9 10-5 5 5 5" />
          </svg>
        </button>
      )}
    </div>
  )
}

/** "Generating quiz…" shown on the empty line where the block will land. */
export function BusyLine({ editor, busy }: { editor: LexicalEditor; busy: { key: string; label: string; topic: string } }) {
  const [rect, setRect] = useState<{ left: number; top: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const el = editor.getElementByKey(busy.key)
      if (!el) { setRect(null); return }
      const r = el.getBoundingClientRect()
      setRect({ left: r.left, top: r.top, width: r.width })
    }
    measure()
    window.addEventListener('scroll', measure, true)
    window.addEventListener('resize', measure)
    const off = editor.registerUpdateListener(() => { requestAnimationFrame(measure) })
    return () => { window.removeEventListener('scroll', measure, true); window.removeEventListener('resize', measure); off() }
  }, [editor, busy.key])
  if (!rect) return null
  return createPortal(
    <div className="gl-busy" style={{ left: rect.left, top: rect.top, width: rect.width }} role="status">
      <span className="gl-busy-dot" aria-hidden="true" />
      Generating {busy.label.toLowerCase()} for {busy.topic}…
    </div>,
    document.body,
  )
}

/** Outlines the freshly written block and puts Accept / Regenerate / Edit prompt / Discard under it. */
export function ReviewBar({ editor, review, onAct }: { editor: LexicalEditor; review: Review; onAct: (a: 'accept' | 'regen' | 'edit' | 'discard') => void }) {
  const [rect, setRect] = useState<{ left: number; top: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const el = editor.getElementByKey(review.key)
      if (!el) { setRect(null); return }
      const r = el.getBoundingClientRect()
      setRect({ left: r.left, top: Math.min(r.bottom + 8, window.innerHeight - 56), width: r.width })
    }
    editor.getElementByKey(review.key)?.classList.add('gl-pending')
    measure()
    window.addEventListener('scroll', measure, true)
    window.addEventListener('resize', measure)
    const off = editor.registerUpdateListener(() => { requestAnimationFrame(measure) })
    return () => {
      window.removeEventListener('scroll', measure, true); window.removeEventListener('resize', measure); off()
      editor.getElementByKey(review.key)?.classList.remove('gl-pending')
    }
  }, [editor, review.key])
  if (!rect) return null
  return createPortal(
    <div className="gl-review" style={{ left: rect.left, top: rect.top, width: rect.width }} role="group" aria-label={`${review.choice.label} draft`}>
      <button type="button" className="gl-btn primary" onClick={() => onAct('accept')}>✓ Accept</button>
      <button type="button" className="gl-btn" onClick={() => onAct('regen')}>↻ Regenerate</button>
      <button type="button" className="gl-btn" onClick={() => onAct('edit')}>✎ Edit prompt</button>
      <span className="gl-grow" />
      <button type="button" className="gl-btn" onClick={() => onAct('discard')}>Discard</button>
    </div>,
    document.body,
  )
}

