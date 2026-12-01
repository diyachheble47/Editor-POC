import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles } from 'lucide-react'
import { BlockIcon, rowIconKey } from '../blockIcons'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import {
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  COMMAND_PRIORITY_CRITICAL,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  KEY_TAB_COMMAND,
  mergeRegister,
} from 'lexical'
import { useEditorUI } from '../context/EditorUIContext'
import { useDocument } from '../../context/DocumentContext'
import { $getRealTopLevelAncestor } from '../blockRegistry'
import { generateBlockAtAnchor } from '../ai/generateBlock'
import { chooseSourceFile, describeSource, knownSources, matchSource, readSourceFile, rememberSource, SourceError } from '../ai/sourceFiles'
import type { SourceFile } from '../ai/sourceFiles'
import type { GenerateChoice } from '../ai/generateChoices'

import { LINE, SWITCH, ITEMS, FILE_ITEMS, FILE_PHRASE, isLooseAgent, nameOf, loadAgentStyle, saveAgentStyle, setLooseAgent, parse, fileRequest, ghostFor, ghostAt } from './generateLineLogic'
import type { Active, AgentStyle, Cmd, Item, Review } from './generateLineLogic'
import { AgentTemplate, BusyLine, ReviewBar } from './GenerateLineParts'
import { commandHighlights, reveal, textNodes } from './generateLineDom'

export function GenerateLinePlugin() {
  const [editor] = useLexicalComposerContext()
  const { update: updateUI } = useEditorUI()
  const { activeDocId, setAiState, aiAbortRef } = useDocument()
  const [active, setActive] = useState<Active | null>(null)
  const [agentStyle, setAgentStyleState] = useState<AgentStyle>(loadAgentStyle)
  setLooseAgent(agentStyle === 'ghost')
  const [idx, setIdx] = useState(0)
  const [variantIdx, setVariantIdx] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  // The line whose generation is running: shown as "Generating …" on that empty line.
  const [busy, setBusy] = useState<{ key: string; label: string; topic: string } | null>(null)
  // The block that was just written and is waiting for Accept / Regenerate / Edit / Discard.
  const [review, setReview] = useState<Review | null>(null)
  // "/agent ... from a file": the file being read, files added so far, and a problem with a file.
  const [reading, setReading] = useState<string | null>(null)
  const [files, setFiles] = useState<readonly SourceFile[]>(() => [...knownSources()])
  const [fileProblem, setFileProblem] = useState<{ text: string; rest: string } | null>(null)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; caretX: number; caretY: number; caretH: number; lineLeft: number; lineTop: number; lineH: number; font: string; cmdLeft: number; cmdWidth: number; shift: number } | null>(null)

  // Command handlers are registered once, so they read the latest state from here.
  const reviewRef = useRef<Review | null>(null)
  reviewRef.current = review
  const live = useRef({ active, idx, variantIdx, dismissed })
  live.current = { active, idx, variantIdx, dismissed }
  const hooks = useRef({ activeDocId, setAiState, aiAbortRef, updateUI })
  hooks.current = { activeDocId, setAiState, aiAbortRef, updateUI }

  // Which block types the chips show for what has been typed.
  const typed = (active?.rest ?? '').trim().toLowerCase()
  const cmd: Cmd = active?.cmd ?? 'generate'
  const parsed = parse(active?.rest ?? '', cmd)
  const matches = [...ITEMS[cmd], ...(cmd === 'agent' ? FILE_ITEMS : [])].filter(c => !typed || nameOf(c).includes(typed))
  const shown = matches
  // The options are listed while no complete type is on the line; after that the grey text takes over.
  const chipsVisible = !!active && !dismissed && !parsed.choice && shown.length > 0
  const navCount = shown.length
  const liveNav = useRef({ shown, navCount, chipsVisible })
  liveNav.current = { shown, navCount, chipsVisible }

  // "/agent workbook " with nothing after it yet: the fill-in sentence is shown.
  const tplKind = active && !dismissed && agentStyle === 'blanks' && cmd === 'agent' && parsed.choice?.kind && parsed.topic === null
    && !fileRequest(active.rest) && typed === nameOf(parsed.choice) ? parsed.choice.kind : null
  const liveTpl = useRef<boolean>(false)
  liveTpl.current = !!tplKind
  // Set when an option was just picked: the first blank then takes the keyboard.
  const focusBlanks = useRef(false)
  // The grey suggestion is drawn at the caret, so it is left out while text follows the caret (it would cover it).
  const ghost = active && active.atEnd && !tplKind ? ghostFor(active.rest, variantIdx, cmd) : null

  // `select`: a part of `text` to leave selected, so the next typing replaces it (the underlined class).
  const setLine = useCallback((key: string, command: Cmd, text: string, select?: [number, number]) => {
    editor.update(() => {
      const p = $getNodeByKey(key)
      if (!$isParagraphNode(p)) return
      p.clear()
      const node = $createTextNode(`/${command} ${text}`)
      p.append(node)
      if (select) {
        const base = command.length + 2
        node.select(base + select[0], base + select[1])
      } else {
        p.selectEnd()
      }
    })
  }, [editor])

  // Which paragraph the caret is on, and whether it is a "/generate" or "/agent" line.
  useEffect(() => {
    return editor.registerUpdateListener(({ editorState }) => {
      const next = editorState.read((): Active | null => {
        if (!editor.isEditable()) return null
        const sel = $getSelection()
        if (!$isRangeSelection(sel)) return null
        const top = $getRealTopLevelAncestor(sel.anchor.getNode())
        if (!top || !$isParagraphNode(top)) return null
        // A selected part of the line (the class after Tab) still belongs to the line; a selection across blocks does not.
        if (!sel.isCollapsed() && $getRealTopLevelAncestor(sel.focus.getNode()) !== top) return null
        const m = LINE.exec(top.getTextContent())
        // "/agent /generate": the newest command wins, so a line can switch from one mode to the other.
        const sw = m && SWITCH.exec(m[2])
        if (m && sw) {
          const key = top.getKey()
          queueMicrotask(() => setLine(key, sw[1].toLowerCase() as Cmd, sw[2] ?? ''))
          return null
        }
        if (!m) return null
        const anchor = sel.anchor
        const text = top.getTextContent()
        // Offset of the caret from the start of the line, then compared with the line's length.
        let before = 0
        for (const child of top.getAllTextNodes()) {
          if (child.is(anchor.getNode())) { before += anchor.offset; break }
          before += child.getTextContentSize()
        }
        return { key: top.getKey(), rest: m[2], cmd: m[1].toLowerCase() as Cmd, atEnd: sel.isCollapsed() && before >= text.length }
      })
      // Focus moved into the fill-in blanks: the line is still the one being worked on.
      if (!next && document.activeElement?.closest('.gl-tpl')) return
      setActive(prev => (prev?.key === next?.key && prev?.rest === next?.rest && prev?.cmd === next?.cmd && prev?.atEnd === next?.atEnd ? prev : next))
    })
  }, [editor, setLine])

  // Typing resets the highlight and brings a dismissed panel back.
  useEffect(() => { setIdx(0); setVariantIdx(0); setDismissed(false) }, [active?.rest, active?.key])
  // The line is marked while it is a prompt line, so the block controls leave its gutter to the mode badge.
  const activeKey = active?.key
  useEffect(() => {
    if (!activeKey) return
    const el = editor.getElementByKey(activeKey)
    el?.classList.add('gl-line')
    return () => { el?.classList.remove('gl-line') }
  }, [activeKey, editor])
  // Keep the highlighted option in view when the list is long.
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    menuRef.current?.querySelector('.gl-opt.on')?.scrollIntoView({ block: 'nearest' })
  }, [idx, chipsVisible])

  // The line whose command word has already glided into the gutter (it does that once).
  const shiftedKey = useRef<string | null>(null)
  // Place the panel under the line and the grey text at the caret.
  useEffect(() => {
    if (!active) { setPos(null); shiftedKey.current = null; return }
    // A measure already queued for the previous line must not run after this effect is gone.
    let stale = false
    const measure = () => {
      if (stale) return
      const el = editor.getElementByKey(active.key)
      if (!el) { setPos(null); return }
      // "/agent " is pushed left out of the line into the gutter (see-through there) and its word is written in its place,
      // so the line itself reads from the topic on. Done first: every position below depends on it.
      const firstText = textNodes(el)[0]
      const slash = firstText ? firstText.data.indexOf('/') : -1
      const hl = commandHighlights()
      let cmdLeft = 0, cmdWidth = 0, shift = 0
      if (hl && firstText && slash >= 0) {
        const typedCmd = /^\/(generate|agent)/i.exec(firstText.data.slice(slash))
        const end = slash + (typedCmd ? typedCmd[0].length : 1 + active.cmd.length)
        const word = document.createRange()
        word.setStart(firstText, slash)
        word.setEnd(firstText, end)
        const whole = document.createRange()
        whole.setStart(firstText, slash)
        whole.setEnd(firstText, /\s/.test(firstText.data[end] ?? '') ? end + 1 : end)
        shift = whole.getBoundingClientRect().width
        el.style.textIndent = `-${shift}px`
        // The first time this line becomes a prompt line, the text glides into the gutter instead of jumping.
        if (shiftedKey.current !== active.key) {
          shiftedKey.current = active.key
          if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            el.animate([{ textIndent: '0px' }, { textIndent: `-${shift}px` }], { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
              .onfinish = () => requestAnimationFrame(measure)
          }
        }
        const b = word.getBoundingClientRect()
        if (b.width) { cmdLeft = b.left; cmdWidth = b.width; hl.set('gl-cmd', hl.make(word)) }
      } else {
        el.style.textIndent = ''
        shiftedKey.current = null
      }
      const r = el.getBoundingClientRect()
      const sel = window.getSelection()
      let cx = r.left, cy = r.top, ch = r.height
      // With the keyboard in the fill-in blanks the selection is not in the line: use the end of its text.
      const range = sel && sel.rangeCount && sel.anchorNode && el.contains(sel.anchorNode)
        ? sel.getRangeAt(0).cloneRange()
        : null
      if (range) {
        range.collapse(false)
        const rects = range.getClientRects()
        const cr = rects.length ? rects[rects.length - 1] : null
        if (cr && cr.height) { cx = cr.right; cy = cr.top; ch = cr.height }
      } else {
        // The right edge of the last character (an empty collapsed range has no box to measure).
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let last: Text | null = null
        while (walker.nextNode()) last = walker.currentNode as Text
        if (last && last.length > 0) {
          const r2 = document.createRange()
          r2.setStart(last, last.length - 1)
          r2.setEnd(last, last.length)
          const cr = r2.getBoundingClientRect()
          if (cr.height) { cx = cr.right; cy = cr.top; ch = cr.height }
        }
      }
      // Under the line; above it when the line is near the bottom of the screen.
      const below = window.innerHeight - r.bottom
      const flip = below < 240 && r.top > below
      setPos({
        left: Math.max(8, Math.min(r.left, window.innerWidth - 480)),
        ...(flip ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
        caretX: cx, caretY: cy, caretH: ch,
        lineLeft: r.left, lineTop: r.top, lineH: r.height, font: getComputedStyle(el).font, cmdLeft, cmdWidth, shift,
      })
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    // Braces matter: Lexical treats anything an update listener returns as its cleanup function.
    const off = editor.registerUpdateListener(() => { requestAnimationFrame(measure) })
    const lineEl = editor.getElementByKey(active.key)
    return () => { stale = true; if (lineEl) lineEl.style.textIndent = ''; window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); off(); commandHighlights()?.delete('gl-cmd') }
  }, [active, editor])

  // pickFile is defined further down; the list rows call it through here.
  const pickFileRef = useRef<(a: Active, item: Item) => Promise<void>>(async () => {})
  const pick = useCallback((i: number) => {
    const { shown: list } = liveNav.current
    const a = live.current.active
    if (!a) return
    const c = list[i]
    // The line stays "quiz " (or "workbook "): "for" (and "from a file" for /agent) are grey suggestions
    // to accept with Tab, not text written for the teacher.
    if (c?.fromFileOf) { void pickFileRef.current(a, c.fromFileOf); return }
    if (c) { focusBlanks.current = a.cmd === 'agent'; setLine(a.key, a.cmd, isLooseAgent() && a.cmd === 'agent' ? `${nameOf(c)} for ` : `${nameOf(c)} `) }
  }, [setLine])

  // Writes one block on the empty line `anchorKey`, then leaves it up for review.
  const startGenerate = useCallback((anchorKey: string, choice: GenerateChoice, topic: string) => {
    const h = hooks.current
    setReview(null)
    // The empty line shows progress (see BusyLine); the side panel is left alone.
    setBusy({ key: anchorKey, label: choice.label, topic })
    // A line near the bottom edge would show its progress half cut off: bring it up first.
    const line = editor.getElementByKey(anchorKey)
    if (line && line.getBoundingClientRect().bottom > window.innerHeight - 200) line.scrollIntoView({ block: 'center', behavior: 'smooth' })
    void generateBlockAtAnchor(editor, anchorKey, choice, topic, { docId: h.activeDocId, setAiState: h.setAiState, aiAbortRef: h.aiAbortRef })
      .then(key => {
        setBusy(null)
        if (!key) return
        reveal(editor, key)
        setReview({ key, choice, topic })
      })
  }, [editor])

  const run = useCallback((a: Active, item: Item, topic: string, sources?: { name: string; text: string }[]) => {
    editor.update(() => {
      const p = $getNodeByKey(a.key)
      if ($isParagraphNode(p)) p.clear() // leaves an empty line: that is where the block lands
    })
    const h = hooks.current
    if (item.kind) {
      // Agent: the side panel writes the whole document and asks for Accept before anything lands.
      h.updateUI({ agent: { id: Date.now(), run: { kind: item.kind, prompt: topic, sources, anchorKey: a.key } }, activeMath: null, activeModel3d: null })
      return
    }
    if (item.choice) startGenerate(a.key, item.choice, topic)
  }, [editor, startGenerate])

  // Accept keeps the block; Regenerate / Edit prompt / Discard take it out again.
  const reviewAct = useCallback((act: 'accept' | 'regen' | 'edit' | 'discard') => {
    const r = reviewRef.current
    if (!r) return
    if (act === 'accept') {
      setReview(null)
      const el = editor.getElementByKey(r.key)
      if (el) { el.classList.add('gl-accepted'); setTimeout(() => el.classList.remove('gl-accepted'), 1200) }
      return
    }
    let lineKey: string | null = null
    editor.update(() => {
      const node = $getNodeByKey(r.key)
      if (!node) return
      const line = $createParagraphNode()
      if (act === 'edit') line.append($createTextNode(`/generate ${r.choice.label.toLowerCase()} for ${r.topic}`))
      node.replace(line)
      lineKey = line.getKey()
      if (act === 'regen') return
      line.selectEnd()
    })
    setReview(null)
    if (act === 'regen' && lineKey) startGenerate(lineKey, r.choice, r.topic)
  }, [editor, startGenerate])

  // Opens the file dialog, reads the file, and puts its name on the line: "workbook from Notes.pdf ".
  const pickFile = useCallback(async (a: Active, item: Item) => {
    const file = await chooseSourceFile()
    editor.focus()
    if (!file) return
    setReading(file.name)
    try {
      const src = rememberSource(await readSourceFile(file))
      setFiles([...knownSources()])
      setLine(a.key, a.cmd, `${nameOf(item)} from ${src.name} `)
    } catch (err) {
      const text = err instanceof SourceError ? err.message : `${file.name} could not be read.`
      setFileProblem({ text, rest: live.current.active?.rest ?? a.rest })
    } finally {
      setReading(null)
    }
  }, [editor, setLine])

  pickFileRef.current = pickFile

  const submit = useCallback(() => {
    const { active: a, variantIdx: vi } = live.current
    if (!a || reading) return
    const p = parse(a.rest, a.cmd)
    if (!p.choice) return
    const fromFile = a.cmd === 'agent' ? fileRequest(a.rest) : null
    const wantsFile = fromFile ?? (ghostAt(a, vi)?.full?.endsWith(FILE_PHRASE) && !p.topic ? { choice: p.choice, from: '' } : null)
    if (wantsFile) {
      const found = matchSource(wantsFile.from)
      if (found) {
        const { source, rest } = found
        run(a, p.choice, `${p.choice.label} from ${source.name}${rest ? `. ${rest}` : ''}`, [{ name: source.name, text: source.text }])
      } else if (!wantsFile.from || /^a file$/i.test(wantsFile.from)) {
        void pickFile(a, p.choice)
      } else {
        setFileProblem({ text: `No file called “${wantsFile.from}” was added yet. Type “from a file” to choose one.`, rest: a.rest })
      }
      return
    }
    const topic = (p.topic ?? '').trim()
    if (topic) { run(a, p.choice, topic); return }
    // A bare type is not enough: use the grey suggestion if there is one, otherwise ask.
    const g = ghostAt(a, vi)
    if (g?.full) { const t = parse(g.full, a.cmd).topic?.trim(); if (t) { run(a, p.choice, t); return } }
    setLine(a.key, a.cmd, `${nameOf(p.choice)} for `)
  }, [run, setLine, pickFile, reading])

  useEffect(() => {
    const when = (fn: (e: KeyboardEvent | null) => boolean) => (e: KeyboardEvent | null) => (live.current.active ? fn(e) : false)
    return mergeRegister(
      editor.registerCommand(KEY_ARROW_DOWN_COMMAND, when(e => step(1, e)), COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(KEY_ARROW_UP_COMMAND, when(e => step(-1, e)), COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(KEY_ENTER_COMMAND, when(e => {
        if (e?.shiftKey) return false
        e?.preventDefault()
        const { chipsVisible: chips } = liveNav.current
        if (chips) pick(live.current.idx)
        else if (liveTpl.current) document.querySelector<HTMLInputElement>('.gl-tpl input')?.focus()
        else submit()
        return true
      }), COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(KEY_TAB_COMMAND, when(e => {
        const a = live.current.active
        if (!a) return false
        if (liveTpl.current) {
          e?.preventDefault()
          document.querySelector<HTMLInputElement>('.gl-tpl input')?.focus()
          return true
        }
        const g = ghostAt(a, live.current.variantIdx)
        if (g?.full) {
          e?.preventDefault()
          setLine(a.key, a.cmd, g.full, g.select)
          const choice = parse(g.full, a.cmd).choice
          if (g.full.endsWith(FILE_PHRASE) && choice) void pickFile(a, choice)
          return true
        }
        if (liveNav.current.chipsVisible) { e?.preventDefault(); pick(live.current.idx); return true }
        return false
      }), COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(KEY_ESCAPE_COMMAND, when(() => {
        if (live.current.dismissed) return false
        setDismissed(true)
        return true
      }), COMMAND_PRIORITY_CRITICAL),
    )
    function step(dir: 1 | -1, e: KeyboardEvent | null): boolean {
      const a = live.current.active
      if (!a) return false
      const g = ghostAt(a, live.current.variantIdx)
      if (g && g.count > 1) {
        e?.preventDefault()
        setVariantIdx(v => (v + dir + g.count) % g.count)
        return true
      }
      const { chipsVisible: chips, navCount: n } = liveNav.current
      if (!chips || n === 0) return false
      e?.preventDefault()
      setIdx(i => (i + dir + n) % n)
      return true
    }
  }, [editor, pick, submit, setLine, pickFile])

  const reviewBar = review ? <ReviewBar editor={editor} review={review} onAct={reviewAct} /> : null
  if (!active || !pos) return <>{busy && <BusyLine editor={editor} busy={busy} />}{reviewBar}</>
  // Once a complete type and topic are on the line, say what Enter will do, so the line never looks dead.
  const topicNow = (parsed.topic ?? '').trim()
  const fromFile = cmd === 'agent' ? fileRequest(active.rest) : null
  const found = fromFile ? matchSource(fromFile.from) : null
  const problem = fileProblem && fileProblem.rest === active.rest ? fileProblem.text : null
  const readyLabel = reading
    ? `Reading ${reading}…`
    : problem
      ? problem
      : fromFile
        ? (found
          ? `Enter to write a ${fromFile.choice.label.toLowerCase()} from ${found.source.name} (${describeSource(found.source)}) in the AI panel${found.rest ? ` · ${found.rest}` : ''}${found.source.truncated ? '. Only the first part of this long file is used.' : ''}`
          : (!fromFile.from || /^a file$/i.test(fromFile.from) ? 'Enter to choose a file (PDF, DOCX, TXT or MD, up to 10 MB)' : null))
        : parsed.choice && topicNow
          ? (cmd === 'agent'
            ? `Enter to write a ${parsed.choice.label.toLowerCase()} about “${topicNow}” in the AI panel`
            : `Enter to add a ${parsed.choice.label.toLowerCase()} about “${topicNow}”`)
          : null
  // Files added earlier can be picked again instead of choosing the file a second time.
  const fileChips = !!fromFile && !found && !reading && files.length > 0
  const showPanel = chipsVisible || fileChips || (!dismissed && readyLabel)

  return createPortal(
    <>
      {busy && <BusyLine editor={editor} busy={busy} />}
      {reviewBar}
      {pos.cmdWidth > 0 && (
        <span className={`gl-cmd-chip ${cmd}`} style={{ left: pos.cmdLeft, top: pos.lineTop + pos.lineH / 2, font: pos.font, '--shift': `${pos.shift}px` } as React.CSSProperties} aria-hidden="true">
          <Sparkles className="gl-cmd-icon" size={17} strokeWidth={1.8} aria-hidden="true" />
          {cmd}
        </span>
      )}
      {tplKind && parsed.choice && (
        <AgentTemplate
          key={`${active.key}:${tplKind}`}
          kind={tplKind}
          pos={pos}
          autoFocus={focusBlanks.current}
          onRun={prompt => run(active, parsed.choice!, prompt)}
          onBack={() => {
            editor.update(() => { const p = $getNodeByKey(active.key); if ($isParagraphNode(p)) p.selectEnd() })
            editor.focus()
          }}
        />
      )}
      {ghost && (
        <span
          className="slash-ghost gl-ghost"
          style={{ left: pos.caretX + 2, top: pos.caretY, height: pos.caretH, lineHeight: `${pos.caretH}px` }}
          aria-hidden="true"
        >
          {ghost.blank
            ? (
              <>
                {ghost.text.slice(0, ghost.blank[0])}
                <span className="gl-ghost-blank">{ghost.text.slice(ghost.blank[0], ghost.blank[1])}</span>
                {ghost.text.slice(ghost.blank[1])}
              </>
            )
            : ghost.text}
          {ghost.count > 1 && <span className="gl-ghost-count">  ↑↓ {ghost.count} options · Tab</span>}
        </span>
      )}
      {showPanel && (
        <div
          className="gl-panel"
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
          role="listbox"
          aria-label={cmd === 'agent' ? 'What to create' : 'Block types'}
          onMouseDown={e => e.preventDefault()} // keep the caret in the document
        >
          {chipsVisible && (
            <>
              <div className="gl-label">{cmd === 'agent' ? 'Write a whole document' : 'Add one block'}</div>
              <div className="gl-menu" ref={menuRef}>
                {shown.map((c, i) => (
                  <button
                    key={c.label}
                    type="button"
                    role="option"
                    aria-selected={i === idx}
                    className={`gl-opt${i === idx ? ' on' : ''}${c.fromFileOf ? ' file' : ''}`}
                    onMouseMove={() => { if (i !== idx) setIdx(i) }}
                    onClick={() => pick(i)}
                  >
                    <span className="gl-opt-icon"><BlockIcon blockKey={rowIconKey(c.label, !!c.fromFileOf)} size={16} /></span>
                    <span className="gl-opt-text">
                      <span className="gl-opt-name">{c.label}</span>
                      {c.desc && <span className="gl-opt-desc">{c.desc}</span>}
                    </span>
                  </button>
                ))}
              </div>
              <div className="gl-keys">
                <span><kbd>↑</kbd><kbd>↓</kbd> choose · <kbd>Enter</kbd> pick · <kbd>Esc</kbd> hide</span>
                {cmd === 'agent' && (
                  <button
                    type="button"
                    className="gl-style"
                    title="Compare the two ways of asking: blanks to fill in, or grey suggestions as you type"
                    onClick={() => setAgentStyleState(prev => { const next = prev === 'blanks' ? 'ghost' : 'blanks'; saveAgentStyle(next); return next })}
                  >
                    Style: {agentStyle === 'blanks' ? 'Blanks' : 'On the go'} ⇄
                  </button>
                )}
              </div>
            </>
          )}
          {fileChips && fromFile && (
            <>
              <div className="gl-label">Use a file</div>
              <div className="gl-chips">
                {files.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    className="gl-chip"
                    onClick={() => { setLine(active.key, 'agent', `${nameOf(fromFile.choice)} from ${f.name} `); editor.focus() }}
                  >
                    {f.name}
                  </button>
                ))}
                <button type="button" className="gl-chip more" onClick={() => { void pickFile(active, fromFile.choice) }}>Choose another…</button>
              </div>
            </>
          )}
          {!chipsVisible && readyLabel && <div className="gl-note" role={problem ? 'alert' : 'status'}>{readyLabel}</div>}
        </div>
      )}
    </>,
    document.body,
  )
}
