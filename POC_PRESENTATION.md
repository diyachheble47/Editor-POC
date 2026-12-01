# Teacher Notebook Editor: POC Presentation

A block editor for teachers, built on **Lexical**, with STEM blocks (graphs, circuits, molecules, charts, flowcharts...) and **AI document generation**.

> **How to read the numbers in this document.** Everything marked *measured* was produced by running the build, the tests or a script on this repository (`vite build`, `esbuild`, `vitest`, `pytest`, `wc`). Runtime numbers (RAM, FPS, CPU, GPU) depend on the machine and the document, so Section 8 explains how to take them live with the built-in `tnbStats()` tool and leaves a table to fill in. None are invented.

---

## Contents

1. [What we built (one page)](#1-what-we-built-one-page)
2. [What is Lexical?](#2-what-is-lexical)
3. [Why Lexical for this project](#3-why-lexical-for-this-project)
4. [Architecture](#4-architecture)
5. [Components](#5-components)
6. [Libraries and bundle sizes](#6-libraries-and-bundle-sizes)
7. [Performance design](#7-performance-design)
8. [Stats](#8-stats)
9. [AI generation](#9-ai-generation)
10. [Data, saving and security](#10-data-saving-and-security)
11. [Known limits and roadmap](#11-known-limits-and-roadmap)
12. [Demo script](#12-demo-script)
13. [Appendix: how to run and re-measure](#13-appendix-how-to-run-and-re-measure)

---

## 1. What we built (one page)

| Area | What it is |
|---|---|
| **Editor** | A Notion-style block editor. Type `/` to insert a block, hover a block for a drag handle, select text for a floating format bar. |
| **Blocks** | Text, headings, lists, quote, code (with language picker), divider, columns, table/spreadsheet (with formulas), matrix, equations (math and chemistry), image, graph, geometry, chart, flowchart, electric circuit, molecule, 3D model, drawing. |
| **AI** | Gemini generates a whole lesson, lesson plan or workbook, streamed block by block. A `/agent` command works on empty documents (generate into the page) and on documents with content (result shown in a side panel with Accept / Decline). |
| **Storage** | FastAPI + SQLite backend. Manual save with revision checking. Documents open with a streaming "typing" effect. |
| **Files** | Images and 3D models are kept in the browser's IndexedDB. The document stores only a short reference. |
| **Quality** | 87 frontend tests and 25 backend tests, strict TypeScript with 0 errors. |

**One design rule runs through the whole project:** the editor must not grow in RAM, CPU or GPU use over time. That is why heavy libraries load only when a document needs them, 3D scenes exist only while on screen, and most visual blocks are plain SVG.

---

## 2. What is Lexical?

**Lexical** is an open-source text editor framework made by Meta (it powers editing in Facebook, Instagram and WhatsApp Web). It is **not** a ready-made editor with a toolbar. It is an engine: it gives you a document model, selection handling, undo/redo and an update pipeline, and you build the editor you want on top.

### 2.1 The problem it solves

Browsers have a built-in editing feature, `contenteditable`, but it is inconsistent across browsers and gives you messy HTML. Every serious editor therefore keeps **its own document model** and treats the DOM as just a view of that model. Lexical does this:

```
   user types / clicks
          │
          ▼
  Lexical intercepts the input  ──►  updates its own state (EditorState)
                                              │
                                              ▼
                              reconciler updates only the changed DOM nodes
```

The document is **data first** (a tree), and the DOM is generated from it. That is why we can save it as JSON, stream it, undo it and generate it with AI.

### 2.2 The core concepts

| Concept | Meaning | Example in this project |
|---|---|---|
| **Editor** | The object that owns everything (`createEditor`, or `<LexicalComposer>` in React). | `src/editor/EditorArea.tsx` |
| **EditorState** | An **immutable snapshot** of the whole document: a tree of nodes plus the selection. Every change creates a new state. | Saved to the server as JSON; undo is "go back to the previous state". |
| **Nodes** | The tree. `RootNode` at the top; below it `ParagraphNode`, `HeadingNode`, `ListNode`, `TableNode`, `TextNode`, and so on. Every node has a unique key. | We register 14+ custom node classes. |
| **ElementNode** | A node that contains children (paragraph, heading, list, table, our columns). | `ColumnsContainerNode`, `ColumnNode` |
| **TextNode** | A run of text with formatting flags (bold, italic, code...). | Normal typed text |
| **DecoratorNode** | A node whose content is drawn by **React**, not by Lexical. This is the door for custom blocks: charts, circuits, 3D... | `GraphNode`, `CircuitNode`, `ChartNode`... |
| **Updates** | You never mutate the document directly. You call `editor.update(() => { ... })` and change nodes inside it. Lexical batches the changes and re-renders once. | Every block edit, every AI-generated block |
| **Commands** | A message bus. `editor.dispatchCommand(UNDO_COMMAND)`. Plugins register handlers with a priority. | Undo/redo buttons, Backspace handling inside blocks |
| **Plugins** | Small React components that attach behaviour (history, lists, tables, slash menu). They return `null` or a bit of UI. | 11 custom plugins, see Section 5.3 |
| **Transforms** | Rules that run when a node changes, to keep the tree valid. | (We use a root-level rule to keep a paragraph after the last block.) |
| **Serialization** | Each node can `exportJSON()` and `importJSON()`. The whole state is `editor.getEditorState().toJSON()`. | Save, load, streaming and AI output all use this |
| **Selection** | Cursor and range, kept in the editor state. | Floating format bar, slash menu |

### 2.3 Key properties worth mentioning in the talk

- **Framework-agnostic core, React bindings on top.** The core is plain TypeScript. `@lexical/react` provides the plugins and components we use.
- **Small and modular.** You install only the packages you need (`@lexical/list`, `@lexical/table`, `@lexical/code-core`...). The editor set we use is about **162 kB gzip**, measured together (Section 6).
- **Immutable, double-buffered state.** Updates happen on a draft state; the committed state is a snapshot. This makes undo/redo and "render only what changed" cheap and safe.
- **Accessible by design.** It builds on real DOM editing, so screen readers, spell check and IME (Chinese/Japanese input) work.
- **Extensible through nodes.** A custom block is one class plus one React component. This is how every STEM block here was built.

### 2.4 A custom block in 20 lines (the pattern used for every STEM block)

```tsx
export class ChartNode extends DecoratorNode<React.ReactElement> {
  __data: ChartData                                   // the block's data lives on the node

  static getType() { return 'chart' }                 // unique name in the saved JSON
  static clone(n: ChartNode) { return new ChartNode(n.__data, n.__key) }

  exportJSON()  { return { type: 'chart', version: 1, ...this.__data } }   // save
  static importJSON(s) { return new ChartNode(s) }                         // load

  createDOM() { return document.createElement('div') }   // an empty container...
  decorate()  { return <ChartComponent ... /> }          // ...that React fills in
}
registerNode(ChartNode)     // one line to add it to the editor
registerBlock({ key: 'chart', label: 'Chart', insert: ... })   // one entry for the slash menu
```

Because the data is plain JSON on the node, **save, load, undo/redo, streaming from the server and AI generation all work for free** for every new block.

---

## 3. Why Lexical for this project

Comparison with the other common choices (qualitative; these are general characteristics, not benchmarks we ran):

| | **Lexical** | ProseMirror / Tiptap | Slate | Quill / Draft.js |
|---|---|---|---|---|
| Origin | Meta, actively developed | Marijn Haverbeke / Tiptap GmbH | Community | Quill: community; Draft.js: Meta, now unmaintained |
| Core size | Small, modular | Moderate | Moderate | Quill: larger; Draft: legacy |
| Custom blocks in React | **Native (`DecoratorNode`)** | Via NodeViews | Native | Awkward |
| Document as JSON | Yes | Yes (schema-based) | Yes | Delta / ContentState |
| Performance on big docs | Good, only changed nodes update | Good | Needs care | Weaker |
| Learning curve | Medium | Steep (schema, transactions) | Medium | Low (but limited) |

**Why it fits us:** our product is mostly *custom interactive blocks* (circuit, molecule, graph, 3D). Lexical's `DecoratorNode` makes each of those a small, self-contained React component, while the text editing, lists, tables, selection and undo come from Lexical.

---

## 4. Architecture

```
┌──────────────────────────── Browser (React 19 + Vite) ────────────────────────────┐
│                                                                                    │
│  TopBar   LeftSidebar (docs, outline)     EditorArea (Lexical)        RightPanel   │
│  ─ save   ─ list, create, delete          ─ ContentEditable            ─ math      │
│  ─ undo   ─ headings outline              ─ RichText, History, List    ─ 3D props  │
│  ─ AI                                     ─ 11 custom plugins          ─ AgentPanel│
│                                           ─ 14+ custom block nodes                 │
│                                                                                    │
│  DocumentContext (docs, save state, AI state)      EditorUIContext (panel state)   │
│  documentStore.ts / api.ts  ◄── fetch + SSE ──►                                    │
│  IndexedDB (images, 3D models)                                                     │
└───────────────────────────────────────┬────────────────────────────────────────────┘
                                         │ HTTP + Server-Sent Events
┌───────────────────────────────────────▼────────────────────────────────────────────┐
│  FastAPI backend                                                                    │
│   /documents  CRUD, segments (PUT with revision check), /stream (typing effect)     │
│   /ai/status, /ai/generate  ──►  Gemini (google-genai) ──► JSON Lines               │
│        ai_prompts.py (what the model is told)   ai_blocks.py (cleans every block)   │
│        relevance.py (drops off-topic circuit/molecule/geometry)                     │
│   SQLite (data/notebook.db)                                                         │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

**Request flows**

- **Open a document:** `GET /documents/{id}/stream` sends small events (`start`, `open`, `text`, `close`, `block`, `done`). `InitStreamPlugin` applies each event to the editor, so the document "types itself in", with the editor read-only meanwhile.
- **Save:** `PUT /documents/{id}/segments/0` with the whole editor JSON and the revision it was based on. A stale revision returns **409** (no silent overwrite).
- **AI:** the browser posts `{title, description, kind, context?}` to `/ai/generate`. The server streams events back, and `aiStreamBuilder.ts` turns each one into a real Lexical node.

---

## 5. Components

### 5.1 Blocks (what the user can insert)

All custom blocks follow the same pattern: a `DecoratorNode` class, a React component, and a self-registering `index.ts`. Adding one is **one import line** in `customNodes.ts`.

| Block | Menu name (type `/` and search it) | Built with | Lines of code | Edit behaviour | AI can create it |
|---|---|---|---|---|---|
| Text, headings 1-3, bullet and numbered lists, quote, divider | Text, Heading 1-3, Bullet List, Numbered List, Quote, Divider | Lexical core | n/a | Normal typing | Yes |
| Code | Code | Lexical code node + Prism | 1 plugin (~190 lines) | Language dropdown, Copy, sample code | Yes |
| Callout (info, tip, warning, caution) | Callout | Custom node | 458 | Click to edit | Yes |
| Columns (2 or 3) | 2 Columns, 3 Columns | `ElementNode` x2 + plugin | 220 | Tab between columns, safe Backspace | No |
| Table / Spreadsheet | Spreadsheet | Custom node, own formula engine | 690 | Cells, formulas (`=SUM(A:B)`), fill down/right, add/remove rows and columns on header hover | Yes |
| Matrix | Matrix | `@lexical/table` | 201 | Size picker, add/remove rows and columns | Yes |
| Math equation | Math | **KaTeX** | 486 | Side panel with live preview | Yes (LaTeX) |
| Chemical equation | Chemical Equation | KaTeX + mhchem + own balancer | 142 + 597 (chemistry engine) | Side panel, balance and validate | Yes |
| Graph | Graph | **JSXGraph** | 677 | Click to add points, drag, connect, plot `y = f(x)` | Yes |
| Geometry | Geometry | Plain SVG | 410 | Polygons, segments, points | Yes |
| **Chart** (bar, line, pie) | Chart | **Plain SVG** (no library) | 298 | Edit data table, switch chart type | Yes |
| **Flowchart** | Flowchart | **React Flow** | 356 | Add shapes, drag, connect, label arrows | Yes |
| Electric circuit | Electric Circuit | **React Flow** + own symbols | 556 | Palette of 14 parts, wires, switches toggle | Yes |
| Molecule | Molecule | Plain SVG + **SmilesDrawer** | 1,125 | Atoms, bonds, benzene, formula or SMILES input, drag | Yes (SMILES) |
| Image | Image | Plain React | 290 | Opens the file picker directly, resize | No |
| 3D model | 3D Model | **three.js** | 842 | Orbit/zoom, animation, material and lighting panel | No |
| Drawing | Drawing | **Excalidraw** | 339 | Full sketch tool, fullscreen | No |

**Editing consistency.** For every interactive block (graph, circuit, flowchart, chart, molecule), the tools and zoom/pan appear **only in edit mode**, entered by clicking the block. Outside edit mode the block is a clean, static picture and scrolling the page never gets captured.

### 5.2 App components

| Component | Role |
|---|---|
| `AppLayout` | Three-column shell: sidebar, editor, right panel. |
| `TopBar` | Document title, save button, "Unsaved changes" state, undo/redo, **Create with AI**. |
| `LeftSidebar` | Document list (create, switch, inline delete confirmation) and a live outline of headings. |
| `RightPanel` | Context panel: equation editor, 3D model properties, or the AI Agent panel. |
| `AgentPanel` | The `/agent` flow: pick Lesson / Lesson plan / Workbook, title and description, live progress, and (for non-empty documents) a read-only preview with **Accept / Decline**. |
| `AiGenerateDialog` | The "Create with AI" dialog for a brand-new document. |
| `EditorArea` | The Lexical composer with all plugins, and a per-block error boundary. |

### 5.3 Lexical plugins we wrote (11)

| Plugin | What it does |
|---|---|
| `SlashCommandPlugin` | The `/` menu: search, categories, keyboard navigation. |
| `BlockControlsPlugin` | Hover drag handle, "add below", action menu, drag-to-reorder with a drop indicator. |
| `BlockMovementPlugin` | `Alt+Shift+Up/Down` moves the selected block. |
| `FloatingFormatPlugin` | Floating bold/italic/code/link bar on text selection. |
| `ColumnsPlugin` | Safe Backspace/Delete at column edges, Tab between columns. |
| `CodeHighlightPlugin`, `CodeLanguagePlugin` | Prism syntax colours; language dropdown, Copy, sample code. |
| `OutlinePlugin` | Feeds the sidebar outline from the headings. |
| `EditorStatePlugin` | Bridges editor state (formatting, undo/redo availability) to React UI. |
| `SavePlugin` | Marks the document dirty on real edits, supplies the snapshot to save. |
| `InitStreamPlugin` | Opens a document by streaming it in; clears undo history after load. |
| `TrailingParagraphPlugin` | Always keeps an empty paragraph after the last block so the cursor can go below it. |

From Lexical itself we use: `RichTextPlugin`, `HistoryPlugin`, `ListPlugin`, `TablePlugin`, `HorizontalRulePlugin`, `TypeaheadMenuPlugin`.

### 5.4 Frontend infrastructure

| Piece | Role |
|---|---|
| `blockRegistry.ts` / `nodeRegistry.ts` | One list of blocks (slash menu, sidebar) and one list of node classes. New blocks self-register. |
| `DocumentContext` | Active document, save state, AI job state, `beforeunload` guard for unsaved work. |
| `EditorUIContext` | Which side panel is open (math, 3D, agent). |
| `documentStore.ts`, `api.ts` | Server calls, SSE reader (`fetch` + stream, abortable), conflict handling. |
| `assetStore.ts` | IndexedDB store for images and 3D models. |
| `aiStreamBuilder.ts` | Turns AI/stream events into real Lexical nodes, including layout for circuits and flowcharts. |
| `BlockErrorBoundary` | If one block crashes, only that block shows an error; the document stays alive. |
| `dev/perfStats.ts` | `tnbStats()`: live RAM, DOM nodes, FPS, 3D scenes, draw calls, long tasks. |

### 5.5 Backend components

| File | Role |
|---|---|
| `routers/documents.py` | CRUD, revisioned segment save (409 on conflict), `/stream` SSE. |
| `routers/ai.py` | `/ai/status`, `/ai/generate` (SSE). |
| `gemini.py` | Streaming call to Gemini; model configurable via `GEMINI_MODEL`. |
| `ai_prompts.py` | The prompt: block formats, structure per lesson type, relevance rules. |
| `ai_blocks.py` | Validates and cleans every block the model returns (types, sizes, ids, SMILES charset...). |
| `relevance.py` | Drops circuit/molecule/geometry blocks when the topic never mentions them. |
| `db.py`, `schemas.py`, `sse.py` | SQLite (WAL mode), request/response models, SSE framing. |

---

## 6. Libraries and bundle sizes

### 6.1 How the sizes were measured

- **Real build** numbers come from `vite build` (production, minified), gzip as reported by Vite.
- **Per-library** numbers come from bundling each library **alone** with `esbuild --minify` and gzipping. Shared code can be counted in more than one library, and the real build tree-shakes slightly better, so these are comparable estimates, not exact additions.
- *gzip* is what travels over the network; *min* is what the browser parses.

### 6.2 What loads when

| Library | Version | Used for | Size (min / gzip) | Loaded |
|---|---|---|---|---|
| **React + ReactDOM** | 19.2 | UI | 189 kB / 59 kB | At start |
| **Lexical editor set** (core + react composer, rich-text, list, table, code, utils, selection) | 0.49 | The editor | 500 kB / **162 kB** | At start |
| **KaTeX** (+ mhchem) | 0.18 | Math and chemistry equations | 294 kB / 83 kB | At start (inside the main bundle) |
| **Prism** (via `@lexical/code-prism`) | n/a | Code colours | included in the Lexical set above | At start |
| **JSXGraph** | 1.14 | Graph block | 1,040 kB / **260 kB** (real chunk) | **On demand**, only for documents with a graph |
| **three.js** (+ GLTF, Draco, Orbit loaders) | 0.183 | 3D model block | 622 kB / **158 kB** (real chunk) | **On demand**, only for documents with a 3D model |
| **React Flow** (`@xyflow/react`) | 12.12 | Circuit and flowchart | 200 kB / 65 kB alone; ~128 kB / 41 kB as the shared real chunk | **On demand**, only for documents with a circuit or flowchart |
| **SmilesDrawer** | 2.4 | SMILES to molecule layout | 191 kB / 56 kB (real chunk) | **On demand**, only the first time SMILES is used |
| **Excalidraw** | 0.18 | Drawing block | very large (own build: ~8 MB min / ~2.4 MB gzip, includes its diagram engine) | **On demand**, only for documents with a drawing |
| Draco decoder (WASM) | n/a | Compressed 3D models | 1.1 MB in `public/draco` | Only when a compressed model loads |

**No library at all (plain SVG + our own code):** chart, geometry, molecule drawing, circuit symbols, spreadsheet formula engine (`formula.ts`: tokenizer + parser, no `eval`), function-plot expression parser for the graph (`expr.ts`, no `eval`), chemistry balancer.

Dev-only tools: TypeScript 6, Vite 8, Vitest 4, Oxlint, jsdom, fake-indexeddb.

### 6.3 The real production build (measured)

| | Raw | gzip |
|---|---|---|
| **Initial JavaScript (the main bundle)** | 1,051 kB | **323 kB** |
| Initial CSS | 230 kB | 41 kB |
| Two tiny runtime chunks (React JSX runtime, bundler runtime) | 9 kB | under 4 kB |
| **What a user downloads to open a plain-text document** | about 1.3 MB | **about 365 kB** |
| Lazy chunks: JSXGraph / three.js / SmilesDrawer / React Flow | 1,040 / 622 / 191 / 128 kB | 260 / 158 / 56 / 41 kB |
| Whole `dist` folder (177 JS files, all fonts, Excalidraw's diagram engine, Draco) | 14 MB on disk | n/a |

**Before and after lazy loading** (measured on this repo): the main bundle was **1,866 kB** when three.js and React Flow were bundled eagerly; it is now **1,051 kB**. The difference (about 840 kB, 600 kB-plus of it three.js) now only downloads for documents that actually contain those blocks.

**What to say about it**
- A teacher opening a text document downloads roughly **365 kB** compressed.
- Opening a document with a graph adds about **260 kB** once (cached afterwards).
- The heaviest piece in the whole project is **Excalidraw**. It is lazy, so it never costs a user who does not use drawings, but it is the first thing to reconsider if size becomes a concern.
- The build warns about a few large chunks; all of them are the lazy ones above.

---

## 7. Performance design

The goal is **no growth in RAM/CPU/GPU over time** and no lag while typing. These are the decisions that deliver it.

| Decision | Effect |
|---|---|
| **Heavy libraries load on demand** (JSXGraph, three.js, React Flow, SmilesDrawer, Excalidraw) | Smaller first load, less parsing and memory for documents that do not use them. |
| **3D scenes only exist while on screen** (IntersectionObserver, 200 px margin) | Offscreen models release their WebGL scene, so GPU memory and draw calls stay flat however many models a document has. |
| **Images and 3D files live in IndexedDB, not in the document** | The saved document is small JSON; no huge base64 in the editor state. |
| **Plain SVG for most visual blocks** | No library in memory, tiny DOM, no per-frame work. |
| **Zoom and pan only in edit mode** | No scroll or wheel listeners are active on blocks you are not editing. |
| **Local drafts for text inputs inside blocks** | Typing in a spreadsheet cell or chart table does not round-trip through the editor on every key. |
| **Block updates write to the document once** (on drop, on release) | Dragging an atom or circuit part previews locally and commits one update. |
| **Streaming applies events, not whole re-renders** | Lexical reconciles only the nodes that changed. |
| **Per-block error boundary** | One failing block cannot take the editor down. |
| **Built-in `tnbStats()`** | Lets us verify all of the above on any machine, in the console. |

---

## 8. Stats

### 8.1 Code and quality (measured)

| Metric | Value |
|---|---|
| TypeScript / TSX / Python source (excluding blank-line filtering, including tests) | **about 15,000 lines** |
| Plus stylesheet | about 3,100 lines of CSS in one file |
| Frontend tests (Vitest) | **87 passing**, 10 test files |
| Backend tests (pytest) | **25 passing** |
| TypeScript errors (`tsc -b`) | **0** |
| Production build | passes |
| Secret scan | none found |
| Custom Lexical node classes | 16 (14 block nodes + 2 for columns), plus Lexical's own heading, list, table, code, quote, rule nodes |
| Custom Lexical plugins | 11 |
| Backend endpoints | 11 (documents CRUD, segments, stream, AI status, AI generate, health) |
| AI block types the server accepts | heading, paragraph, lists, equation (chemistry), math, callout, quote, divider, code, table, matrix, graph, geometry, molecule, chart, flowchart, circuit |

Lines of code by area (measured with `wc -l`):

| Area | Lines |
|---|---|
| Molecule block (incl. formula and SMILES converters) | 1,125 |
| Lexical plugins | 1,465 |
| App components (TopBar, Sidebar, panels, AI) | 1,340 |
| 3D model block | 842 |
| Spreadsheet block | 690 |
| Graph block | 677 |
| Chemistry engine | 597 |
| Circuit block | 556 |
| Backend app | 993 |
| Backend tests | 286 |

### 8.2 Bundle (measured)

See Section 6.3. Headline: **323 kB gzip initial JS + 41 kB gzip CSS**, with about 520 kB gzip of heavy libraries deferred until needed (JSXGraph, three.js, SmilesDrawer, React Flow).

### 8.3 Runtime stats (fill in live)

RAM, FPS, CPU and GPU depend on the machine and the document, so they are taken in the browser with the built-in tool. In the browser console:

```js
tnbStats()          // one snapshot as a table (takes about 1 s because it samples FPS)
tnbStats.watch(5)   // a snapshot every 5 seconds
tnbStats.stop()
tnbStats.history    // every snapshot so far, to compare over time
```

`tnbStats()` prints a short report. Run it once, scroll to a heavy block (3D model, graph...), run it again, and the second run shows the before and after:

```
Elements
  Total elements in doc                                  10
  Light (text) elements                                   9
  Heavy elements (3D, graph, circuit, flowchart, drawing) 1

1 - Only light elements active, 1 heavy element not loaded yet
  In viewport (all / heavy), Heavy loaded, 3D scenes live, RAM, CPU long tasks, GPU draw calls

2 - 1 of 1 heavy element loaded, 1 3D scene live  (after 3s)
  the same rows, plus "RAM change over 3s"

RAM 50.04 MB -> 61.19 MB (+11.15 MB) right when 1 heavy element loaded. CPU: clean, no blocking. GPU draw calls 0 -> 30 per frame.

FPS
  state 1   60
  state 2   60
```

It also works without a heavy block: the report then says there is nothing heavy and the numbers show the plain-text baseline. For CPU and GPU use over time, also open Chrome's Performance monitor (DevTools, Cmd/Ctrl+Shift+P, "Show Performance monitor").

Suggested measurements for the talk (record one row each):

| Scenario | JS heap (MB) | DOM nodes | FPS | Long tasks | 3D scenes live | Notes |
|---|---|---|---|---|---|---|
| Empty document, just opened | | | | | | baseline |
| Plain-text document, 50 paragraphs | | | | | | |
| AI-generated lesson (about 45 blocks, mixed) | | | | | | |
| Same lesson, after 10 minutes of editing | | | | | | **should match the row above: this proves no memory growth** |
| Document with 5 3D models, scrolled through | | | | | | "3D scenes live" should stay low (offscreen ones are released) |
| Document with 5 graphs | | | | | | JSXGraph is the heaviest block, so worth showing |

---

## 9. AI generation

### 9.1 The model and the flow

- **Model:** Google Gemini, default `gemini-3.1-flash-lite` (set `GEMINI_MODEL` in `backend/.env` to change it). The API key lives only on the server.
- **The AI never sees our code.** It only knows what we write in the prompt each time (`ai_prompts.py`): the allowed block formats, the structure of each document type, and the rules.
- **Output format:** JSON Lines, one block per line. The server validates every line (`ai_blocks.py`), then streams it to the browser as SSE. The browser builds a real Lexical node from each event, so the document appears block by block.

### 9.2 Two entry points

| Entry | Behaviour |
|---|---|
| **Create with AI** (top bar) | New document: title, description, type, generated straight into it. |
| **`/agent`** | **Empty page:** pick Lesson / Lesson plan / Workbook, give a title, it generates into the page. **Page with content:** the existing text is sent as context; the result appears in a **side panel** with Accept (appends to the document) and Decline. It never overwrites the document by itself. |

Document types: **Lesson builder** (the lesson itself), **Lesson plan** (for the teacher, with a timed stage table), **Workbook** (for students, with answer key). Each targets about 40 to 60 blocks.

### 9.3 Making it relevant, not just rich

| Layer | What it does |
|---|---|
| **Prompt** | Splits blocks into "fit any subject" (table, callout, chart, flowchart, graph, equation, list) and "subject-specific" (circuit only for electricity, molecule only for chemistry, geometry only for shapes). Demands variety and at least 40 blocks, 3 tables, 3 callouts. |
| **Block cleaning** | Every block is checked and sanitised server-side (allowed types, sizes, ids, number of parts, SMILES characters). Invalid blocks are dropped, never crash the stream. |
| **Relevance filter** | A circuit, molecule or geometry block is dropped unless the title, description, existing text or text written so far mentions its subject. |
| **Layout on our side** | The AI gives circuits and flowcharts as parts and connections only. Our code lays them out (rectangle loop for series circuits, layered top-down for flowcharts), so the AI never needs to know coordinates. |

### 9.4 What the AI can build

Text, headings, lists, callouts, quotes, dividers, code, tables (with formulas), matrices, **math** (LaTeX, in a Math block) and **chemical equations** (in a chemistry block), graphs, geometry, **charts**, **flowcharts**, circuits and molecules (by SMILES, so any molecule is possible).

---

## 10. Data, saving and security

### 10.1 Data model

- A document is one **Lexical JSON tree**, stored in SQLite (`documents` + `document_segments`), with a **revision number**.
- **Save is manual.** The editor shows "Unsaved changes"; closing or reloading with unsaved work triggers a browser warning.
- **409 on conflict.** If the server copy changed since you loaded it, the save is rejected instead of overwriting.
- **Images and 3D models:** the file is stored in the browser's IndexedDB under an id; the document stores `idb-asset:<id>`. Deleting a document also removes the files it alone used.

### 10.2 Security

| Topic | Status |
|---|---|
| Gemini API key | Server-side only, in `.env`, not committed. |
| User text rendered as HTML | Only KaTeX output uses `dangerouslySetInnerHTML`; KaTeX does not execute scripts. |
| Math and chart/graph expressions | Parsed by our own tokenizer/parser. **No `eval`** anywhere in our code. |
| AI output | Validated and sanitised server-side before it reaches the browser. |
| CORS | Limited to the local dev origins. |
| Dependencies | `npm audit fix` applied; the remaining advisories are in Excalidraw's diagram-engine chain and need a breaking upgrade. |

---

## 11. Known limits and roadmap

Be upfront about these in the talk; they are the honest "next steps".

| Item | Detail | Suggested next step |
|---|---|---|
| **Images and 3D files are per browser** | They live in IndexedDB, so another browser or device shows "file not found". | Decide on server-side file storage if documents must be shared. |
| **No authentication** | One local user; the AI endpoint has no rate limit. | Add auth and rate limiting before any deployment. |
| **Conflict handling** | A 409 shows an error but offers no merge. | Add "reload" / "keep mine" choices. |
| **Spreadsheet** | Row/column insert does not adjust existing formula references; insert only after, not before. | Reference adjustment on insert/delete. |
| **Geometry** | No zoom/pan; only polygons and segments. | Consider JSXGraph if real constructions are needed. |
| **Whole document is mounted** | Offscreen blocks stay in the DOM (except 3D, which is released). | Virtualise very long documents if needed. |
| **Orphaned model files** | Removing a 3D block leaves its file in IndexedDB until the document is deleted. | Wire the existing cleanup tool into save. |
| **Excalidraw weight** | Largest dependency by far, though lazy. | Re-evaluate whether drawing is needed. |
| **AI quality** | A small model can still pick a poor diagram; the relevance filter only drops, it does not replace. | Try a larger model for the final document. |
| **Tests** | No browser/end-to-end tests; several blocks (circuit, flowchart, chart rendering) are only covered through data tests. | Add Playwright smoke tests. |

---

## 12. Demo script

A 10-minute flow that touches every strength:

1. **Open the app.** Point out the three-column layout and the document list.
2. **Type `/`.** Show the slash menu and its categories; insert a heading and a callout.
3. **Insert a Chart** (`/chart`). Click it, switch bar to pie, edit a value. Click outside: clean static chart.
4. **Insert a Flowchart** (`/flowchart`). Add a decision, connect it, label an arrow Yes/No.
5. **Molecule.** Pick **SMILES**, paste `O=C(c1ccccc1)OOC(=O)c1ccccc1` (benzoyl peroxide). Then drag a ring, switch to Bond mode, drag from an atom to make a new bond.
6. **Graph.** Plot `x^2`, add points, drag one.
7. **Spreadsheet.** Enter numbers, `=SUM(A:B)` in a total cell, drag-fill with Ctrl+D.
8. **Circuit.** Add a battery, switch and bulb; toggle the switch.
9. **AI.** Click **Create with AI**: "Series and parallel circuits", type Lesson builder. Watch it stream block by block. Then a second one on a chemistry topic to show the relevance rules (molecules, no circuits).
10. **`/agent` on a document with content.** Show the side panel, Accept and Decline.
11. **Performance.** Open the console, run `tnbStats()`, scroll a document with 3D models and show that "3D scenes live" stays low.
12. **Close with Section 11.** Say what is solid and what is next.

---

## 13. Appendix: how to run and re-measure

```bash
# Frontend
npm install
npm run dev                         # http://localhost:5173

# Backend
cd backend
python -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env                # add GEMINI_API_KEY
.venv/bin/uvicorn app.main:app --port 8000 --reload

# Checks
npx tsc -b                          # types: 0 errors
npx vitest run                      # 87 tests
cd backend && .venv/bin/python -m pytest -q     # 25 tests
npx oxlint src                      # lint

# Bundle sizes
npx vite build                      # prints every chunk with raw and gzip size
```

To re-measure a single library the same way this document did: bundle it alone with `esbuild --bundle --minify --format=esm` and gzip the output.
