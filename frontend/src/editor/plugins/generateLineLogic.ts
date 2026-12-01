import { GENERATE_CHOICES } from '../ai/generateChoices'
import type { GenerateChoice } from '../ai/generateChoices'

// "/generate" and "/agent" as prompt lines inside the document (no second dropdown).
//
// Choosing Generate (or Agent) in the slash menu leaves "/generate " (or "/agent ") on
// the line. While the caret is on such a line, a small panel under it lists what can be
// made. Picking one turns the line into "quiz for " and asks what it is about.
//  - /generate: Enter inserts exactly one block where the line was (generateBlockAtAnchor).
//  - /agent: Enter starts the AI Agent panel, which writes a whole workbook, lesson or
//    lesson plan and asks for Accept before anything lands in the document.
//    "/agent workbook from a file" opens the file dialog; the chosen file's text is what the AI writes from.
// Grey text after the caret suggests the next word: " for", or a variant such as
// "series". Tab accepts it, Up/Down cycle through variants.
//
// A bare type never generates by itself: the teacher must say what it is about.

// The command alone ("/agent") counts too, so the choices show as soon as it is typed.
export const LINE = /^\s*\/(generate|agent)(?:\s|$)(.*)$/i
/** A second command typed after the first one: it replaces it. */
export const SWITCH = /^\s*\/(generate|agent)(?:\s(.*))?$/i

// Most used first, so the five shown by default are the ones teachers reach for.
export const ORDER = ['Quiz', 'Table', 'Circuit', 'Graph', 'Drawing']
export const CHOICES: GenerateChoice[] = [
  ...ORDER.map(l => GENERATE_CHOICES.find(c => c.label === l)).filter((c): c is GenerateChoice => !!c),
  ...GENERATE_CHOICES.filter(c => !ORDER.includes(c.label)),
]
export type Cmd = 'generate' | 'agent'
export type AgentKind = 'workbook' | 'lesson' | 'lesson_plan'

/** Something the chips offer: one block type (generate) or one kind of whole document (agent). */
export interface Item { label: string; desc?: string; choice?: GenerateChoice; kind?: AgentKind; /** A list row that writes this item from a file the teacher chooses. */ fromFileOf?: Item }
export const ITEMS: Record<Cmd, Item[]> = {
  generate: CHOICES.map(choice => ({ label: choice.label, choice })),
  agent: [
    { label: 'Workbook', kind: 'workbook', desc: 'Exercises and an answer key for students to fill in' },
    { label: 'Lesson builder', kind: 'lesson', desc: 'A full lesson: explanation, examples and quick checks' },
    { label: 'Lesson plan', kind: 'lesson_plan', desc: 'A timed plan with objectives, activities and homework' },
  ],
}
/** Shown after the three kinds in the /agent list, in muted text: the same documents, written from a file. */
export const FILE_ITEMS: Item[] = ITEMS.agent.map(it => ({ label: `${it.label} from a file`, desc: 'Choose a PDF, DOCX, TXT or MD', fromFileOf: it }))
export const nameOf = (c: Item) => c.label.toLowerCase()

// After "/agent workbook" the line offers a sentence with blanks to fill in (Tab moves between them).
export type TemplatePart = string | { hint: string }
export const BASE_TEMPLATE: TemplatePart[] = ['on', { hint: 'e.g. Photosynthesis' }, 'for', { hint: 'e.g. Class 8' }, 'students']
export const TEMPLATES: Record<AgentKind, TemplatePart[]> = {
  workbook: BASE_TEMPLATE,
  lesson: BASE_TEMPLATE,
  lesson_plan: [...BASE_TEMPLATE, 'for', { hint: 'e.g. 45 minutes' }],
}

/** The request the AI is given, from the blanks that were filled (only the topic is required). */
export function composeAgentPrompt(kind: AgentKind, values: string[], extra: string): string {
  const [topic = '', who = '', length = ''] = values.map(v => v.trim())
  let out = topic
  if (who) out += ` for ${who} students`
  if (kind === 'lesson_plan' && length) out += `, ${length} long`
  const more = extra.trim()
  return more ? `${out}. ${more}` : out
}

// Variants offered as grey text after "<type> for ".
export const VARIANTS: Record<string, string[]> = {
  circuit: ['series', 'parallel', 'switch and bulb'],
  quiz: ['5 questions', 'true or false'],
  table: ['comparison', 'timetable'],
  graph: ['linear', 'quadratic'],
  chart: ['bar chart', 'pie chart'],
}

// Two ways to ask /agent for a document, kept side by side so they can be compared:
//   'blanks'  after the type, a sentence with blanks to fill in (Tab moves between them)
//   'ghost'   after the type, the teacher just types the topic and grey text suggests the rest, "on the go"
export type AgentStyle = 'blanks' | 'ghost'
export const STYLE_KEY = 'editor-poc:agent-style'
export function loadAgentStyle(): AgentStyle {
  try { return localStorage.getItem(STYLE_KEY) === 'ghost' ? 'ghost' : 'blanks' } catch { return 'blanks' }
}
export function saveAgentStyle(style: AgentStyle) {
  try { localStorage.setItem(STYLE_KEY, style) } catch { /* private window: the choice just is not remembered */ }
}
// Read by parse() and ghostFor(); set from the plugin each render. The default keeps them as they were.
let looseAgent = false
export function setLooseAgent(on: boolean) { looseAgent = on }
export function isLooseAgent() { return looseAgent }

export interface Parsed { choice: Item | null; topic: string | null }

/** Splits what follows "/generate " into a known block type and what comes after "for". */
export function parse(rest: string, cmd: Cmd = 'generate'): Parsed {
  const s = rest.replace(/^\s+/, '')
  const lower = s.toLowerCase()
  // Longest label first, so "chemical equation" is never taken for a shorter name.
  const byLen = [...ITEMS[cmd]].sort((a, b) => b.label.length - a.label.length)
  for (const c of byLen) {
    const n = nameOf(c)
    if (lower === n || lower.startsWith(n + ' ')) {
      const tail = s.slice(n.length)
      const m = tail.match(/^\s+for(?:\s+([\s\S]*))?$/i)
      if (m) return { choice: c, topic: m[1] ?? '' }
      // "ghost" style: whatever follows the type is the topic ("workbook circuits"), unless it starts a "from <file>" request.
      const bare = tail.trim()
      if (looseAgent && cmd === 'agent' && bare && !/^from(\s|$)/i.test(bare)) return { choice: c, topic: bare }
      return { choice: c, topic: null }
    }
  }
  return { choice: null, topic: null }
}

/** `blank`: the part of `text` that is shown underlined (a value to edit); `select`: the same part inside `full`. */
export interface Ghost { text: string; full: string | null; count: number; blank?: [number, number]; select?: [number, number] }

export const FILE_PHRASE = 'from a file'

/** "/agent workbook from <file>": the text after "from ", or null when the line is not a "from" line. */
export function fileRequest(rest: string): { choice: Item; from: string } | null {
  const { choice, topic } = parse(rest, 'agent')
  if (!choice || topic !== null) return null
  const tail = rest.replace(/^\s+/, '').slice(nameOf(choice).length)
  const m = tail.match(/^\s+from(?:\s+([\s\S]*))?$/i)
  return m ? { choice, from: (m[1] ?? '').trim() } : null
}

/** Grey suggestions after an agent type: " for <topic>" or " from a file", whichever the typing leads to. */
export function agentGhost(choice: Item, rest: string, variantIdx: number): Ghost | null {
  const name = nameOf(choice)
  const tail = rest.replace(/^\s+/, '').slice(name.length)
  const typed = tail.replace(/^\s+/, '').toLowerCase()
  const options: { text: string; full: string }[] = []
  if (typed === '') options.push({ text: /\s$/.test(rest) ? 'for ' : ' for', full: `${name} for ` })
  else if ('for '.startsWith(typed) && typed !== 'for') options.push({ text: 'for '.slice(typed.length), full: `${name} for ` })
  if (typed === '') options.push({ text: /\s$/.test(rest) ? FILE_PHRASE : ` ${FILE_PHRASE}`, full: `${name} ${FILE_PHRASE}` })
  else if (FILE_PHRASE.startsWith(typed) && typed !== FILE_PHRASE) options.push({ text: FILE_PHRASE.slice(typed.length), full: `${name} ${FILE_PHRASE}` })
  if (!options.length) return null
  return { ...options[variantIdx % options.length], count: options.length }
}

/** Who the suggestion after a topic is written for. The class is the part the teacher is likely to change. */
export const CLASSES = ['Class 8', 'Class 4', 'Class 6', 'Class 10']
export const hasFor = (t: string) => /\sfor\s/i.test(` ${t} `)

/** "ghost" style, after "workbook for ": a hint for the topic, then " for Class 8 students" once there is one. */
export function agentGhostLoose(choice: Item, rest: string, variantIdx: number): Ghost | null {
  const name = nameOf(choice)
  const tail = rest.replace(/^\s+/, '').slice(name.length).trim()
  const gap = /\s$/.test(rest) ? '' : ' '
  const topic = tail.replace(/^for\b\s*/i, '')
  if (!topic) return { text: `${gap}e.g. Photosynthesis`, full: null, count: 1 }
  if (hasFor(topic)) return null
  const partial = /\s(f|fo|for)$/i.exec(tail)
  const base = partial ? tail.slice(0, partial.index) : tail
  const typed = partial ? partial[1].toLowerCase() : ''
  const options = CLASSES
    .map(c => ({ c, v: choice.kind === 'lesson_plan' ? `for ${c} students, 45 minutes` : `for ${c} students` }))
    .filter(o => o.v.startsWith(typed))
  if (!options.length) return null
  const { c, v } = options[variantIdx % options.length]
  const text = (partial ? '' : gap) + v.slice(typed.length)
  const inV = v.indexOf(c)
  const full = `${name} ${base} ${v}`
  const fromText = text.length - (v.length - inV)
  const fromFull = full.length - (v.length - inV)
  return {
    text, full, count: options.length,
    blank: [fromText, fromText + c.length],
    select: [fromFull, fromFull + c.length],
  }
}

export function ghostFor(rest: string, variantIdx: number, cmd: Cmd = 'generate'): Ghost | null {
  const { choice, topic } = parse(rest, cmd)
  if (!choice) return null
  if (looseAgent && cmd === 'agent') return agentGhostLoose(choice, rest, variantIdx)
  if (topic === null) {
    if (cmd === 'agent') return agentGhost(choice, rest, variantIdx)
    return { text: /\s$/.test(rest) ? 'for ' : ' for', full: `${nameOf(choice)} for `, count: 1 }
  }
  const variants = cmd === 'generate' ? (VARIANTS[nameOf(choice)] ?? []) : []
  const options = variants.filter(v => v.startsWith(topic.toLowerCase()) && v.length > topic.length)
  if (options.length) {
    const v = options[variantIdx % options.length]
    return { text: v.slice(topic.length), full: `${nameOf(choice)} for ${v}`, count: options.length }
  }
  return null
}

/** `atEnd`: the caret is at the end of the line (nothing is written after it). */
export interface Active { key: string; rest: string; cmd: Cmd; atEnd: boolean }
/** The grey suggestion for the line, only while the caret is at its end. */
export function ghostAt(a: Active, variantIdx: number): Ghost | null {
  return a.atEnd ? ghostFor(a.rest, variantIdx, a.cmd) : null
}

export interface Review { key: string; choice: GenerateChoice; topic: string }
